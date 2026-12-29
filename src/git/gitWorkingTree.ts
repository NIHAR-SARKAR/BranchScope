import * as fs from 'fs';
import * as path from 'path';
import type { ChangedFile, CommitOptions, ConflictFile, WorkingTree } from '../shared/messages';
import { commitArgs } from './commands';
import { GitInspector } from './gitInspector';
import { parseChangedFiles, parseUnmerged } from './parser';
import { GitError, runGitRaw, safeName } from './run';

/** Windows limits a command line to 32,767 characters. */
const MAX_PATH_CHARACTERS = 20_000;

/** Everything about files that are not committed yet. */
export class GitWorkingTree extends GitInspector {
  async getWorkingTree(): Promise<Omit<WorkingTree, 'recentMessages'>> {
    const diff = (...args: string[]) => this.exec(['diff', '-z', '-M', '--no-ext-diff', ...args, '--']);
    const [stagedNames, stagedCounts, names, counts, untracked, unmerged, headMessage, pushed, preparedMessage] = await Promise.all([
      diff('--cached', '--name-status'),
      diff('--cached', '--numstat'),
      diff('--name-status'),
      diff('--numstat'),
      this.listFiles(),
      this.exec(['ls-files', '-z', '--unmerged']),
      this.exec(['log', '-1', '--no-show-signature', '--format=%B']).catch(() => ''),
      this.exec(['for-each-ref', '--contains=HEAD', '--count=1', '--format=%(refname:short)', 'refs/remotes']).catch(() => ''),
      this.getPreparedMessage(),
    ]);
    const conflicts = parseUnmerged(unmerged);
    const isConflicted = new Set(conflicts.map((c) => c.path));
    const clean = (files: ChangedFile[]) => files.filter((f) => !isConflicted.has(f.path));
    return {
      staged: clean(parseChangedFiles(stagedNames, stagedCounts).files),
      unstaged: [
        ...clean(parseChangedFiles(names, counts).files),
        ...untracked.map((file): ChangedFile => ({ path: file, status: 'U', insertions: 0, deletions: 0 })),
      ],
      conflicts,
      ...(conflicts.length ? await this.getConflictSides() : { ours: '', theirs: '' }),
      headMessage: headMessage.trim(),
      headPushedTo: pushed.trim() || undefined,
      preparedMessage,
    };
  }

  /** The message git suggests for concluding a merge or squash. */
  private async getPreparedMessage(): Promise<string> {
    const operation = await this.getOperation();
    if (operation && operation !== 'merge') return '';
    const message = (await this.readGitFile('MERGE_MSG')) || (await this.readGitFile('SQUASH_MSG'));
    return message
      .split(/\r?\n/)
      .filter((line) => !line.startsWith('#'))
      .join('\n')
      .trim();
  }

  private async readGitFile(name: string): Promise<string> {
    try {
      return await fs.promises.readFile(path.join(await this.getGitDir(), name), 'utf8');
    } catch {
      return '';
    }
  }

  /**
   * Names the two sides of a conflict. During a rebase git's "ours" is the branch
   * being rebased onto, the opposite of what people expect, so names are shown instead.
   */
  private async getConflictSides(): Promise<{ ours: string; theirs: string }> {
    const operation = await this.getOperation();
    const current = (await this.getCurrentBranch()) ?? 'HEAD';
    if (operation === 'rebase') {
      const read = async (name: string) =>
        ((await this.readGitFile(`rebase-merge/${name}`)) || (await this.readGitFile(`rebase-apply/${name}`))).trim();
      const [onto, branch] = await Promise.all([read('onto'), read('head-name')]);
      return {
        ours: onto ? await this.describe(onto) : 'HEAD',
        theirs: branch.startsWith('refs/heads/') ? branch.slice('refs/heads/'.length) : 'your commit',
      };
    }
    const file = { merge: 'MERGE_HEAD', 'cherry-pick': 'CHERRY_PICK_HEAD', revert: 'REVERT_HEAD' };
    if (!operation) return { ours: current, theirs: 'incoming changes' };
    if (operation === 'am') return { ours: current, theirs: 'patch' };
    const hash = (await this.readGitFile(file[operation])).split('\n')[0].trim();
    if (operation === 'revert') return { ours: current, theirs: `before ${hash.slice(0, 7)}` };
    return { ours: current, theirs: await this.describe(hash) };
  }

  /** The name of a branch or tag at this commit, or else its short hash. */
  private async describe(hash: string): Promise<string> {
    const names = await this.exec([
      'for-each-ref', `--points-at=${hash}`, '--count=1', '--format=%(refname:short)', 'refs/heads', 'refs/remotes', 'refs/tags',
    ]).catch(() => '');
    return names.trim() || hash.slice(0, 7);
  }

  /** Untracked files, or with `ignored` the ignored ones. */
  private async listFiles(...options: ('--ignored' | '--directory')[]): Promise<string[]> {
    return (await this.exec(['ls-files', '-z', '--others', '--exclude-standard', ...options])).split('\0').filter(Boolean);
  }

  /** What a cleanup would delete. Folders end with a slash. Other repositories inside this one are left out. */
  async getCleanable(includeIgnored: boolean): Promise<string[]> {
    const [files, folders, ignored] = await Promise.all([
      this.listFiles(),
      this.listFiles('--directory'),
      this.listFiles('--ignored', '--directory'),
    ]);
    const isRepository = (p: string) => p.endsWith('/') && fs.existsSync(path.join(this.root, p, '.git'));
    const nested = [...files, ...folders, ...ignored].filter(isRepository);
    // A folder can only be deleted as a whole when nothing in it has to stay.
    const mustStay = includeIgnored ? nested : [...nested, ...ignored];
    const result = folders.flatMap((entry) => {
      if (isRepository(entry)) return [];
      if (!entry.endsWith('/') || !mustStay.some((p) => p.startsWith(entry))) return [entry];
      return files.filter((f) => f.startsWith(entry) && !isRepository(f));
    });
    const isCovered = (p: string) => result.some((r) => r.endsWith('/') && p.startsWith(r));
    if (includeIgnored) result.push(...ignored.filter((p) => !isRepository(p) && !isCovered(p)));
    return result.sort();
  }

  async stage(files: ChangedFile[]): Promise<void> {
    await this.forPaths(files, ['add', '-A']);
  }

  async unstage(files: ChangedFile[]): Promise<void> {
    await this.forPaths(files, ['reset', '-q']);
  }

  /** Restores files to their staged version. */
  async discard(files: ChangedFile[]): Promise<void> {
    await this.forPaths(files, ['checkout', '-q']);
  }

  /** Runs a command on files, in several steps when there are too many for one. */
  private async forPaths(files: Pick<ChangedFile, 'path' | 'oldPath' | 'status'>[], command: string[]): Promise<void> {
    // A rename consists of two paths.
    const paths = files.flatMap((f) => (f.status === 'R' && f.oldPath ? [f.oldPath, f.path] : [f.path]));
    for (let start = 0; start < paths.length; ) {
      let end = start;
      for (let size = 0; end < paths.length && (end === start || size + paths[end].length < MAX_PATH_CHARACTERS); end++) {
        size += paths[end].length + 3;
      }
      await this.exec(['--literal-pathspecs', ...command, '--', ...paths.slice(start, end)]);
      start = end;
    }
  }

  /** Settles a conflict with one side, or with the file as it is now. */
  async resolveConflict(file: ConflictFile, using: 'ours' | 'theirs' | 'file'): Promise<void> {
    const git = (...args: string[]) => this.exec(['--literal-pathspecs', ...args, '--', file.path]);
    if (using === 'ours' ? file.oursDeleted : using === 'theirs' && file.theirsDeleted) {
      await git('rm', '-q');
      return;
    }
    if (using !== 'file') await git('checkout', '-q', `--${using}`);
    await git('add', '-A');
  }

  /** Whether a file has changes, or is untracked or ignored, so that overwriting it would lose something. */
  async hasChanges(filePath: string): Promise<boolean> {
    return !!(await this.exec(['--literal-pathspecs', 'status', '--porcelain', '--ignored', '-z', '--', filePath]));
  }

  /** Puts a version of a file into the folder and the staging area. */
  async restoreFile(hash: string, filePath: string): Promise<void> {
    await this.exec(['--literal-pathspecs', 'checkout', '-q', hash, '--', filePath]);
  }

  /** Deletes a file and stages that. */
  async removeFile(filePath: string): Promise<void> {
    await this.exec(['--literal-pathspecs', 'rm', '-q', '-f', '--ignore-unmatch', '--', filePath]);
    await fs.promises.rm(path.join(this.root, filePath), { force: true });
  }

  /** Commits as patches that keep the author and message, in the given order. */
  async formatPatch(hashes: string[]): Promise<Buffer> {
    const patches: Buffer[] = [];
    for (const hash of hashes) patches.push(await runGitRaw(['format-patch', '--stdout', '--binary', '--no-signature', '--no-ext-diff', '-1', hash], { cwd: this.root }));
    return Buffer.concat(patches);
  }

  /** Uncommitted changes as a patch: the staged ones, or all including new files. */
  async formatChanges(onlyStaged: boolean): Promise<Buffer> {
    const diff = (env?: Record<string, string>) => runGitRaw(['diff', '--cached', '--binary', '--no-color', '--no-ext-diff', '--'], { cwd: this.root, env });
    if (onlyStaged) return diff();
    // Staged in a copy of the staging area, so that the real one stays as it is.
    const index = path.join(await this.getGitDir(), 'index');
    const copy = `${index}.branchscope`;
    try {
      if (fs.existsSync(index)) await fs.promises.copyFile(index, copy);
      const env = { GIT_INDEX_FILE: copy };
      await this.exec(['add', '-A'], { env });
      return await diff(env);
    } finally {
      await fs.promises.rm(copy, { force: true });
    }
  }

  async hasConflictMarkers(filePath: string): Promise<boolean> {
    try {
      return /^<{7} [^]*^>{7} /m.test(await fs.promises.readFile(path.join(this.root, filePath), 'utf8'));
    } catch {
      return false;
    }
  }

  async commit(options: CommitOptions): Promise<void> {
    const { newBranch } = options;
    const previous = await this.getCurrentBranch();
    if (newBranch) await this.exec(['checkout', '-q', '-b', safeName(newBranch)]);
    try {
      await this.exec(commitArgs(options), { input: options.message });
    } catch (err) {
      // E.g. a hook refused the commit: do not leave an empty branch behind.
      if (newBranch) await this.leaveNewBranch(newBranch, previous).catch(() => undefined);
      throw err;
    }
  }

  /** Both branches are at the same commit, so files and staged changes stay as they are. */
  private async leaveNewBranch(name: string, previous: string | undefined): Promise<void> {
    if (previous) await this.exec(['symbolic-ref', 'HEAD', `refs/heads/${previous}`]);
    else await this.exec(['checkout', '-q', '--detach']);
    await this.exec(['branch', '-q', '-D', name]);
  }

  /** Adds a pattern to the .gitignore file at the top of the repository. */
  async ignore(pattern: string): Promise<void> {
    if (/[\r\n]/.test(pattern)) throw new GitError('Names with line breaks cannot be ignored.', '');
    const file = path.join(this.root, '.gitignore');
    const content = fs.existsSync(file) ? await fs.promises.readFile(file, 'utf8') : '';
    const eol = content.includes('\r\n') ? '\r\n' : '\n';
    if (content.split(/\r?\n/).includes(pattern)) return;
    await fs.promises.appendFile(file, `${content && !content.endsWith('\n') ? eol : ''}${pattern}${eol}`);
  }
}
