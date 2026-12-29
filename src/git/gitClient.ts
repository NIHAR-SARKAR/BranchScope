import { spawn } from 'child_process';
import * as fs from 'fs';
import * as path from 'path';
import { UNCOMMITTED } from '../shared/messages';
import type {
  ChangedFile,
  CommitOrder,
  DiffStats,
  GitCommit,
  GitCommitDetail,
  GitOperation,
  GitRef,
  GitStash,
  LogQuery,
  RepoState,
  RepoStatus,
  ResetMode,
  TagDetail,
} from '../shared/messages';
import {
  DETAIL_FORMAT,
  REF_FORMAT,
  STASH_FORMAT,
  TAG_FORMAT,
  logFormat,
  parseChangedFiles,
  parseCommitHeader,
  parseGitLog,
  parseRefs,
  parseStashes,
  parseStatus,
  parseTag,
  type ParsedRefs,
} from './parser';
import { toWebUrl } from './remoteUrl';

const MAX_OUTPUT_BYTES = 100 * 1024 * 1024;

export class GitError extends Error {
  constructor(
    message: string,
    readonly stderr: string
  ) {
    super(message);
  }
}

export interface LogOptions {
  order: CommitOrder;
  firstParent: boolean;
  useMailmap: boolean;
  showTags: boolean;
  /** Also show commits that only the reflog still knows. */
  includeReflogs: boolean;
}

export const defaultLogOptions: LogOptions = {
  order: 'topo',
  firstParent: false,
  useMailmap: true,
  showTags: true,
  includeReflogs: false,
};

let gitPath = 'git';

/** Uses another Git executable, e.g. a portable installation. */
export function setGitPath(path: string): void {
  gitPath = path;
}

interface RunOptions {
  cwd?: string;
  input?: string;
  signal?: AbortSignal;
}

function runGit(args: string[], options: RunOptions = {}): Promise<string> {
  return new Promise((resolve, reject) => {
    const child = spawn(gitPath, args, {
      cwd: options.cwd,
      env: {
        ...process.env,
        LC_ALL: 'C',
        // There is no terminal: never wait for an editor or a password prompt.
        GIT_EDITOR: 'true',
        GIT_TERMINAL_PROMPT: '0',
        // Reading the repository must not rewrite the index and retrigger the watcher.
        GIT_OPTIONAL_LOCKS: '0',
      },
      shell: false,
      windowsHide: true,
      signal: options.signal,
    });

    // Decode only once complete: a chunk can end in the middle of a UTF-8 character.
    const stdout: Buffer[] = [];
    const stderr: Buffer[] = [];
    let size = 0;

    child.stdout.on('data', (data: Buffer) => {
      size += data.length;
      if (size > MAX_OUTPUT_BYTES) {
        child.kill();
        reject(new GitError(`git ${args[0]} produced too much output.`, ''));
        return;
      }
      stdout.push(data);
    });
    child.stderr.on('data', (data: Buffer) => stderr.push(data));

    child.on('error', (err) => {
      reject(new GitError(err.name === 'AbortError' ? 'Cancelled.' : `Could not run git: ${err.message}`, ''));
    });
    child.on('close', (code) => {
      const out = Buffer.concat(stdout).toString('utf8');
      if (code === 0) {
        resolve(out);
        return;
      }
      const err = Buffer.concat(stderr).toString('utf8').trim();
      // Conflicts are reported on stdout.
      reject(new GitError(err || out.trim() || `git ${args[0]} exited with code ${code}.`, err));
    });

    // git may exit without reading its input.
    child.stdin.on('error', () => undefined);
    child.stdin.end(options.input ?? '');
  });
}

/** Rejects names git would read as an option. */
function safeName(name: string): string {
  if (!name || name.startsWith('-')) throw new GitError(`Invalid name: "${name}"`, '');
  return name;
}

const REF_PATTERNS = ['refs/heads', 'refs/remotes', 'refs/tags'];

export class GitClient {
  private gitDir?: Promise<string>;

  constructor(readonly root: string) {}

  static async isGitInstalled(): Promise<boolean> {
    try {
      await runGit(['--version']);
      return true;
    } catch {
      return false;
    }
  }

  static async findRepoRoot(cwd: string): Promise<string> {
    const out = await runGit(['rev-parse', '--show-toplevel'], { cwd });
    return path.normalize(out.replace(/\r?\n$/, ''));
  }

  exec(args: string[], options: Omit<RunOptions, 'cwd'> = {}): Promise<string> {
    return runGit(args, { ...options, cwd: this.root });
  }

  // ---- Reading ----

  getGitDir(): Promise<string> {
    this.gitDir ??= this.exec(['rev-parse', '--absolute-git-dir']).then((out) => path.normalize(out.trim()));
    return this.gitDir;
  }

  /** Directory shared by all worktrees, where branches and tags live. */
  async getCommonDir(): Promise<string> {
    const out = await this.exec(['rev-parse', '--git-common-dir']);
    return path.resolve(this.root, out.trim());
  }

  async getRemotes(): Promise<string[]> {
    return (await this.exec(['remote'])).split('\n').filter(Boolean);
  }

  /** Address of the given remote, or of the main one when passed a list or nothing. */
  async getRemoteUrl(from?: string[] | string): Promise<string | undefined> {
    const remotes = typeof from === 'string' ? [from] : (from ?? (await this.getRemotes()));
    const remote = remotes.includes('origin') ? 'origin' : remotes[0];
    if (!remote) return undefined;
    return (await this.exec(['remote', 'get-url', remote])).trim() || undefined;
  }

  async getRefs(remotes?: string[]): Promise<ParsedRefs> {
    const [out, names] = await Promise.all([
      this.exec(['for-each-ref', `--format=${REF_FORMAT}`, ...REF_PATTERNS]),
      remotes ?? this.getRemotes(),
    ]);
    return parseRefs(out, names);
  }

  /** Changes whenever a ref or HEAD moves; used to skip needless reloads. */
  async getRefsSignature(): Promise<string> {
    const [refs, head, branch] = await Promise.all([
      this.exec(['for-each-ref', '--format=%(refname) %(objectname)']),
      this.getHead(),
      this.getCurrentBranch(),
    ]);
    return `${head}\n${branch}\n${refs}`;
  }

  async getHead(): Promise<string | undefined> {
    try {
      return (await this.exec(['rev-parse', '--verify', '--quiet', 'HEAD'])).trim();
    } catch {
      return undefined;
    }
  }

  async getCurrentBranch(): Promise<string | undefined> {
    try {
      return (await this.exec(['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim();
    } catch {
      return undefined;
    }
  }

  async getStatus(): Promise<RepoStatus> {
    const [head, branch, status, operation] = await Promise.all([
      this.getHead(),
      this.getCurrentBranch(),
      this.exec(['status', '--porcelain', '-z']),
      this.getOperation(),
    ]);
    return { head, branch, operation, ...parseStatus(status) };
  }

  async getOperation(): Promise<GitOperation | undefined> {
    const gitDir = await this.getGitDir();
    const has = (name: string) => fs.existsSync(path.join(gitDir, name));
    // A rebase also writes CHERRY_PICK_HEAD when it stops, so check it first.
    if (has('rebase-merge') || has('rebase-apply')) return 'rebase';
    if (has('MERGE_HEAD')) return 'merge';
    if (has('CHERRY_PICK_HEAD')) return 'cherry-pick';
    if (has('REVERT_HEAD')) return 'revert';
    return undefined;
  }

  async getRepoState(): Promise<RepoState> {
    const remotes = await this.getRemotes();
    const [refs, stashes, status] = await Promise.all([this.getRefs(remotes), this.getStashes(), this.getStatus()]);
    const remoteUrl = await this.getRemoteUrl(remotes);
    const webUrl = remoteUrl && toWebUrl(remoteUrl);
    return { root: this.root, branches: refs.branches, remotes, webUrl, stashes, status };
  }

  async getLog(
    query: LogQuery,
    offset: number,
    limit: number,
    options: LogOptions = defaultLogOptions
  ): Promise<{ commits: GitCommit[]; hasMore: boolean }> {
    const [refs, head] = await Promise.all([this.getRefs(), this.getHead()]);
    if (!head && refs.byCommit.size === 0) return { commits: [], hasMore: false };

    const args = [
      '--literal-pathspecs',
      'log',
      '-z',
      '--no-color',
      '--no-show-signature',
      `--${options.order}-order`,
      `--format=${logFormat(options.useMailmap)}`,
      ...(options.firstParent ? ['--first-parent'] : []),
      `--skip=${offset}`,
      // One extra commit tells whether there is another page.
      `--max-count=${limit + 1}`,
    ];

    let input: string | undefined;
    if (query.filePath) {
      if (!head) return { commits: [], hasMore: false };
      args.push('--follow', 'HEAD', '--', query.filePath);
    } else {
      const selection = this.selectRefs(query, refs, head, options);
      if (!selection) return { commits: [], hasMore: false };
      args.push(...selection.args, '--');
      input = selection.input;
    }

    const commits = parseGitLog(await this.exec(args, { input }), refs.byCommit);
    return { commits: commits.slice(0, limit), hasMore: commits.length > limit };
  }

  /** Hashes of the shown commits that touch a file whose path contains `text`. */
  async findCommitsByFile(text: string, query: LogQuery, options = defaultLogOptions): Promise<string[]> {
    const [refs, head] = await Promise.all([this.getRefs(), this.getHead()]);
    const selection = this.selectRefs(query, refs, head, options);
    if (!selection) return [];
    const pattern = text.replace(/\\/g, '/').replace(/[*?[\]]/g, '\\$&');
    const out = await this.exec(['log', '--no-show-signature', '--format=%H', ...selection.args, '--', `:(top,icase)*${pattern}*`], {
      input: selection.input,
    });
    return out.split('\n').filter(Boolean);
  }

  /** Revision arguments for the visible branches, or undefined when nothing is visible. */
  private selectRefs(
    query: LogQuery,
    refs: ParsedRefs,
    head: string | undefined,
    options: LogOptions
  ): { args: string[]; input?: string } | undefined {
    if (query.hiddenRefs.length === 0) {
      if (!head && refs.byCommit.size === 0) return undefined;
      return {
        args: [
          '--branches',
          ...(options.showTags ? ['--tags'] : []),
          ...(query.showRemotes ? ['--remotes'] : []),
          ...(options.includeReflogs ? ['--reflog'] : []),
          ...(head ? ['HEAD'] : []),
        ],
      };
    }
    // Tags are left out here, otherwise they would keep hidden branches visible.
    const hidden = new Set(query.hiddenRefs);
    const visible = refs.branches
      .filter((b) => !hidden.has(b.fullName) && (query.showRemotes || b.type === 'head'))
      .map((b) => b.fullName);
    const detached = !refs.branches.some((b) => b.current);
    if (head && detached) visible.push('HEAD');
    if (visible.length === 0) return undefined;
    // Passed through stdin because a long list would exceed the command line limit.
    return { args: ['--stdin'], input: visible.join('\n') + '\n' };
  }

  async getCommitDetail(hash: string, isStash = false): Promise<GitCommitDetail> {
    if (hash === UNCOMMITTED) {
      const head = await this.getHead();
      const { files, stats } = await this.getChangedFiles(head, UNCOMMITTED);
      return {
        hash,
        parents: head ? [head] : [],
        body: '',
        committer: '',
        committerEmail: '',
        commitDate: '',
        signature: 'N',
        stats,
        changedFiles: files,
      };
    }
    const header = parseCommitHeader(
      await this.exec(['log', '-1', '-z', '--no-color', '--no-show-signature', `--format=${DETAIL_FORMAT}`, hash, '--'])
    );
    // Merges are compared with their first parent, i.e. what the merge brought in.
    const { files, stats } = await this.getChangedFiles(header.parents[0], header.hash);
    if (isStash && header.parents[2]) {
      // A stash keeps untracked files in a third parent.
      const untracked = await this.getChangedFiles(undefined, header.parents[2]);
      files.push(...untracked.files.map((f) => ({ ...f, revision: header.parents[2] })));
      stats.files += untracked.stats.files;
      stats.insertions += untracked.stats.insertions;
    }
    return { ...header, stats, changedFiles: files };
  }

  /**
   * Files changed between two commits. `to` can be the working tree; without
   * `from`, everything in `to` counts as added.
   */
  async getChangedFiles(from: string | undefined, to: string): Promise<{ files: ChangedFile[]; stats: DiffStats }> {
    if (to === UNCOMMITTED) return this.getWorkingTreeChanges(from);
    const run = (format: string) =>
      this.exec([
        'diff-tree',
        '-r',
        '-z',
        '-M',
        '--no-commit-id',
        '--no-ext-diff',
        format,
        ...(from ? [from, to] : ['--root', to]),
        '--',
      ]);
    const [nameStatus, numstat] = await Promise.all([run('--name-status'), run('--numstat')]);
    return parseChangedFiles(nameStatus, numstat);
  }

  private async getWorkingTreeChanges(from: string | undefined): Promise<{ files: ChangedFile[]; stats: DiffStats }> {
    const run = (format: string) =>
      this.exec(['diff', '-z', '-M', '--no-ext-diff', format, ...(from ? [from] : ['--cached']), '--']);
    const [nameStatus, numstat, untracked] = await Promise.all([
      run('--name-status'),
      run('--numstat'),
      this.exec(['ls-files', '-z', '--others', '--exclude-standard']),
    ]);
    const { files, stats } = parseChangedFiles(nameStatus, numstat);
    // Conflicted files are listed twice.
    const unique = [...new Map(files.map((f) => [f.path, f])).values()];
    for (const path of untracked.split('\0').filter(Boolean)) {
      unique.push({ path, status: 'U', insertions: 0, deletions: 0 });
    }
    return { files: unique, stats: { ...stats, files: unique.length } };
  }

  /** Branches and tags whose history includes a commit. */
  async getContaining(hash: string): Promise<{ refs: string[]; inHead: boolean }> {
    const [refs, inHead] = await Promise.all([
      this.exec(['for-each-ref', `--contains=${hash}`, '--format=%(refname:short)%00%(symref)', ...REF_PATTERNS]),
      this.isAncestorOfHead(hash),
    ]);
    const names = refs.split('\n').flatMap((line) => {
      const [name, symref] = line.split('\0');
      return name && !symref ? [name] : [];
    });
    return { refs: names, inHead };
  }

  async isAncestorOfHead(hash: string): Promise<boolean> {
    try {
      await this.exec(['merge-base', '--is-ancestor', hash, 'HEAD']);
      return true;
    } catch {
      return false;
    }
  }

  async getTag(name: string): Promise<TagDetail | undefined> {
    return parseTag(name, await this.exec(['for-each-ref', `--format=${TAG_FORMAT}`, `refs/tags/${name}`]));
  }

  getFileContent(ref: string, filePath: string): Promise<string> {
    return this.exec(['show', '--no-ext-diff', `${ref}:${filePath}`]);
  }

  async getStashes(): Promise<GitStash[]> {
    // An explicit --date would turn stash@{0} into stash@{<date>}, so rely on list order.
    return parseStashes(await this.exec(['stash', 'list', '-z', '--no-show-signature', `--format=${STASH_FORMAT}`]));
  }

  // ---- Commits ----

  async checkoutDetached(hash: string): Promise<void> {
    await this.exec(['checkout', '--detach', hash, '--']);
  }

  async cherryPick(hash: string, mainline?: number): Promise<void> {
    await this.exec(['cherry-pick', ...(mainline ? ['-m', String(mainline)] : []), hash]);
  }

  async revert(hash: string, mainline?: number): Promise<void> {
    await this.exec(['revert', '--no-edit', ...(mainline ? ['-m', String(mainline)] : []), hash]);
  }

  async reset(hash: string, mode: ResetMode): Promise<void> {
    await this.exec(['reset', `--${mode}`, hash, '--']);
  }

  async mergeCommit(hash: string): Promise<void> {
    await this.exec(['merge', '--no-edit', hash]);
  }

  /** Removes a commit from the current branch by replaying the ones after it. */
  async dropCommit(hash: string): Promise<void> {
    if (!(await this.isAncestorOfHead(hash))) {
      throw new GitError('Only commits on the checked-out branch can be dropped.', '');
    }
    const { parents } = parseCommitHeader(await this.exec(['log', '-1', '-z', '--no-show-signature', `--format=${DETAIL_FORMAT}`, hash, '--']));
    if (parents.length !== 1) throw new GitError('The first commit and merge commits cannot be dropped.', '');
    if ((await this.exec(['rev-list', '--merges', '--max-count=1', `${hash}..HEAD`])).trim()) {
      throw new GitError('This commit cannot be dropped because there are merges after it.', '');
    }
    await this.exec(['rebase', '--onto', parents[0], hash]);
  }

  // ---- Working tree ----

  async stashChanges(message: string, includeUntracked: boolean): Promise<void> {
    await this.exec(['stash', 'push', ...(includeUntracked ? ['--include-untracked'] : []), ...(message ? ['-m', message] : [])]);
  }

  async cleanUntracked(): Promise<void> {
    await this.exec(['clean', '-f', '-d']);
  }

  // ---- Branches ----

  async checkoutBranch(name: string): Promise<void> {
    await this.exec(['checkout', safeName(name), '--']);
  }

  async checkoutRemoteBranch(ref: GitRef): Promise<void> {
    await this.exec(['checkout', '-b', safeName(ref.name), '--track', `${ref.remote}/${ref.name}`]);
  }

  async createBranch(name: string, hash: string): Promise<void> {
    await this.exec(['checkout', '-b', safeName(name), hash, '--']);
  }

  async renameBranch(oldName: string, newName: string): Promise<void> {
    await this.exec(['branch', '-m', safeName(oldName), safeName(newName)]);
  }

  async deleteBranch(name: string, force = false): Promise<void> {
    await this.exec(['branch', force ? '-D' : '-d', safeName(name)]);
  }

  async merge(ref: string, noFastForward = false): Promise<void> {
    await this.exec(['merge', '--no-edit', ...(noFastForward ? ['--no-ff'] : []), safeName(ref)]);
  }

  /** Rebases the current branch, or checks out and rebases another one. */
  async rebase(ref: string, branch?: string): Promise<void> {
    await this.exec(['rebase', safeName(ref), ...(branch ? [safeName(branch)] : [])]);
  }

  async finishOperation(operation: GitOperation, action: 'continue' | 'skip' | 'abort'): Promise<void> {
    await this.exec([operation, `--${action}`]);
  }

  // ---- Tags ----

  /** Creates an annotated tag when a message is given, a lightweight one otherwise. */
  async addTag(name: string, hash: string, message?: string): Promise<void> {
    await this.exec(['tag', ...(message === undefined ? [] : ['-a', '-m', message]), safeName(name), hash]);
  }

  async deleteTag(name: string): Promise<void> {
    await this.exec(['tag', '-d', safeName(name)]);
  }

  // ---- Stashes ----

  async stash(action: 'apply' | 'pop' | 'drop', stash: GitStash): Promise<void> {
    await this.exec(['stash', action, await this.locateStash(stash)]);
  }

  /** Creates a branch where the stash was made and moves the stashed changes there. */
  async stashBranch(name: string, stash: GitStash): Promise<void> {
    await this.exec(['stash', 'branch', safeName(name), await this.locateStash(stash)]);
  }

  /** Positions shift when stashes change elsewhere; never act on a different one. */
  private async locateStash(stash: GitStash): Promise<string> {
    const current = (await this.getStashes())[stash.index];
    if (current?.hash !== stash.hash) {
      throw new GitError('The stash list has changed. Refresh and try again.', '');
    }
    return `stash@{${stash.index}}`;
  }

  // ---- Remotes ----

  async fetch(options: { prune?: boolean; pruneTags?: boolean } = {}, signal?: AbortSignal): Promise<void> {
    const args = ['fetch', '--all'];
    // --prune-tags has no effect, or is refused, without --prune.
    if (options.prune || options.pruneTags) args.push('--prune');
    if (options.pruneTags) args.push('--prune-tags');
    await this.exec(args, { signal });
  }

  /** Updates a local branch that is not checked out from its remote counterpart. */
  async fetchIntoLocal(ref: GitRef, force: boolean, signal?: AbortSignal): Promise<void> {
    const refspec = `${force ? '+' : ''}refs/heads/${ref.name}:refs/heads/${ref.name}`;
    await this.exec(['fetch', safeName(ref.remote ?? ''), refspec], { signal });
  }

  /** Pulls the upstream branch, or the given remote branch, into the current one. */
  async pull(ref?: GitRef, signal?: AbortSignal): Promise<void> {
    await this.exec(['pull', '--no-edit', ...(ref ? [safeName(ref.remote ?? ''), `refs/heads/${ref.name}`] : [])], { signal });
  }

  async push(target: PushTarget, signal?: AbortSignal): Promise<void> {
    const { remote, branch, remoteBranch = branch, force, setUpstream } = target;
    const args = ['push'];
    // Refuses to overwrite commits that were not fetched yet.
    if (force) args.push('--force-with-lease');
    if (setUpstream) args.push('--set-upstream');
    args.push(safeName(remote), `refs/heads/${branch}:refs/heads/${remoteBranch}`);
    await this.exec(args, { signal });
  }

  async pushTag(remote: string, name: string, signal?: AbortSignal): Promise<void> {
    await this.exec(['push', safeName(remote), `refs/tags/${name}`], { signal });
  }

  /** Deletes a branch or tag, given by its full name on the remote. */
  async deleteOnRemote(remote: string, fullName: string, signal?: AbortSignal): Promise<void> {
    await this.exec(['push', safeName(remote), '--delete', fullName], { signal });
  }

  async addRemote(name: string, url: string): Promise<void> {
    await this.exec(['remote', 'add', '--', safeName(name), url]);
  }

  async setRemoteUrl(name: string, url: string): Promise<void> {
    await this.exec(['remote', 'set-url', '--', safeName(name), url]);
  }

  async renameRemote(name: string, newName: string): Promise<void> {
    await this.exec(['remote', 'rename', safeName(name), safeName(newName)]);
  }

  async removeRemote(name: string): Promise<void> {
    await this.exec(['remote', 'remove', safeName(name)]);
  }

  async pruneRemote(name: string, signal?: AbortSignal): Promise<void> {
    await this.exec(['remote', 'prune', safeName(name)], { signal });
  }
}

export interface PushTarget {
  remote: string;
  branch: string;
  /** Name on the remote when it differs. */
  remoteBranch?: string;
  force?: boolean;
  setUpstream?: boolean;
}
