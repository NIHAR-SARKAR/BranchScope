import * as fs from 'fs';
import * as path from 'path';
import { operationNames } from '../shared/messages';
import type { RebaseCommit, RebasePlan, RebaseStep } from '../shared/messages';
import { groupSteps, hasOwnMessage, joinMessages, stepsError } from '../shared/rebase';
import { GitWorkingTree } from './gitWorkingTree';
import { parseRebaseCommits, REBASE_FORMAT } from './parser';
import { GitError, isGitAtLeast } from './run';

/** More could not be edited sensibly, and usually means the wrong starting point. */
const MAX_COMMITS = 500;

/** Where a rebase starts: at a commit of the current branch, or on top of another branch. */
export type RebaseStart = { commit: string } | { onto: string; name: string };

export interface RebaseOptions {
  /** Sets uncommitted changes aside and restores them afterwards. */
  autostash: boolean;
  /** Lets other branches that point at rewritten commits follow. */
  moveBranches: boolean;
}

/** Quotes text for the shell git uses, also on Windows. */
const shellQuote = (text: string) => `'${text.replace(/'/g, `'\\''`)}'`;

const oneLine = (text: string) => text.split('\n')[0];

/**
 * Writes git's list of steps. Messages come from files and are applied by a command
 * in the list, so that "continue" gives the same result here and in a terminal.
 */
export function buildTodo(
  steps: RebaseStep[],
  commits: RebaseCommit[],
  moveBranches: boolean,
  messageFile: (message: string) => string
): string {
  const known = new Map(commits.map((c) => [c.hash, c]));
  const leaders = new Map(groupSteps(steps).map((g) => [g.leader, g]));
  const lines: string[] = [];
  // Written once the whole group is done.
  let pending: string[] = [];
  const flush = () => {
    lines.push(...pending);
    pending = [];
  };

  for (const step of steps) {
    const commit = known.get(step.hash)!;
    const subject = oneLine(commit.message);
    const group = leaders.get(step);
    if (group) {
      flush();
      const message = (step.message ?? joinMessages(group, known)).trim();
      if (hasOwnMessage(group) && (message !== commit.message || group.followers.length > 0)) {
        pending.push(`exec git commit --amend --allow-empty -q -F ${shellQuote(messageFile(message))}`);
      }
    }
    const command = step.action === 'drop' ? 'drop' : group ? (step.action === 'edit' ? 'edit' : 'pick') : 'fixup';
    lines.push(`${command} ${step.hash} ${subject}`);
    if (moveBranches) pending.push(...commit.branches.map((name) => `update-ref refs/heads/${name}`));
  }
  flush();
  return `${lines.join('\n')}\n`;
}

/** Everything that rewrites commits of the current branch. */
export class GitHistory extends GitWorkingTree {
  /** Reads the commits a rebase would rewrite, and refuses what cannot be done safely. */
  async getRebasePlan(start: RebaseStart): Promise<RebasePlan> {
    const operation = await this.getOperation();
    if (operation) throw new GitError(`Finish or abort the ${operationNames[operation]} first.`, '');
    const head = await this.getHead();
    if (!head) throw new GitError('There are no commits yet.', '');

    let base: string | undefined;
    let name: string;
    if ('onto' in start) {
      base = (await this.exec(['rev-parse', '--verify', `${start.onto}^{commit}`])).trim();
      name = start.name;
    } else {
      if (!(await this.isAncestorOfHead(start.commit))) {
        throw new GitError('This commit is not on the checked-out branch.', '');
      }
      const parents = (await this.exec(['rev-list', '--parents', '--max-count=1', start.commit])).trim().split(' ').slice(1);
      if (parents.length > 1) throw new GitError('Merge commits cannot be edited.', '');
      base = parents[0];
      name = base ? base.slice(0, 7) : 'the beginning';
    }

    const range = base ? [`${base}..HEAD`] : ['HEAD'];
    if ((await this.exec(['rev-list', '--merges', '--max-count=1', ...range])).trim()) {
      throw new GitError('These commits cannot be edited because there is a merge among them.', '');
    }
    const [log, branches, unpushed, status, canMove] = await Promise.all([
      this.exec(['log', '-z', '--reverse', '--topo-order', '--no-show-signature', `--max-count=${MAX_COMMITS + 1}`, `--format=${REBASE_FORMAT}`, ...range]),
      this.getOtherBranches(),
      this.exec(['rev-list', '--count', ...range, '--not', '--remotes']),
      this.getStatus(),
      isGitAtLeast(2, 38),
    ]);
    const commits = parseRebaseCommits(log).map((c) => ({ ...c, branches: branches.get(c.hash) ?? [] }));
    if (commits.length === 0) throw new GitError(`The current branch has no commits that are not on ${name} already.`, '');
    if (commits.length > MAX_COMMITS) throw new GitError(`More than ${MAX_COMMITS} commits would be rewritten. Choose a later starting point.`, '');
    return {
      base,
      name,
      head,
      branch: status.branch,
      commits,
      pushed: commits.length - Number(unpushed),
      changes: status.changes,
      canMoveBranches: canMove && commits.some((c) => c.branches.length > 0),
    };
  }

  /** Local branches by commit, without the current one and those checked out in other folders. */
  private async getOtherBranches(): Promise<Map<string, string[]>> {
    const format = (await isGitAtLeast(2, 23)) ? '%(objectname) %(HEAD) %(refname)%00%(worktreepath)' : '%(objectname) %(HEAD) %(refname)%00';
    const result = new Map<string, string[]>();
    for (const line of (await this.exec(['for-each-ref', `--format=${format}`, 'refs/heads'])).split('\n')) {
      const [, hash, current, name, worktree] = line.match(/^(\w+) (.) refs\/heads\/([^\0]+)\0(.*)$/) ?? [];
      if (hash && current !== '*' && !worktree) result.set(hash, [...(result.get(hash) ?? []), name]);
    }
    return result;
  }

  /** Rewrites the commits of a plan. Stops, like any rebase, on conflicts and at commits to edit. */
  async rebaseSteps(plan: RebasePlan, steps: RebaseStep[], options: RebaseOptions): Promise<void> {
    const error = stepsError(steps, !!plan.base);
    if (error) throw new GitError(error, '');
    const isComplete = steps.length === plan.commits.length && new Set(steps.map((s) => s.hash)).size === steps.length;
    if (!isComplete || !plan.commits.every((c) => steps.some((s) => s.hash === c.hash)) || (await this.getHead()) !== plan.head) {
      throw new GitError('The branch has changed in the meantime. Start again with its current commits.', '');
    }

    const folder = await this.getRebaseFolder();
    await fs.promises.rm(folder, { recursive: true, force: true });
    await fs.promises.mkdir(folder, { recursive: true });
    const files: [string, string][] = [];
    const addFile = (name: string, content: string) => {
      files.push([path.join(folder, name), content]);
      return `${folder.replace(/\\/g, '/')}/${name}`;
    };
    const moveBranches = options.moveBranches && plan.canMoveBranches;
    const todo = addFile('todo', buildTodo(steps, plan.commits, moveBranches, (message) => addFile(`message-${files.length}`, `${message}\n`)));
    for (const [file, content] of files) await fs.promises.writeFile(file, content);

    await this.exec(
      [
        ...(moveBranches ? [] : ['-c', 'rebase.updateRefs=false']),
        'rebase',
        '--interactive',
        '--no-autosquash',
        options.autostash ? '--autostash' : '--no-autostash',
        ...(moveBranches ? ['--update-refs'] : []),
        // Commits whose changes are already there would otherwise stop the rebase.
        ...((await isGitAtLeast(2, 26)) ? ['--empty=drop'] : []),
        plan.base ?? '--root',
      ],
      // Git asks an editor for the steps. This one copies ours, using nothing but the shell itself.
      { env: { GIT_SEQUENCE_EDITOR: `f() { while IFS= read -r line; do printf '%s\\n' "$line"; done < ${shellQuote(todo)} > "$1"; }; f` } }
    );
  }

  private async getRebaseFolder(): Promise<string> {
    return path.join(await this.getGitDir(), 'branchscope-rebase');
  }

  /** Deletes the messages kept for a rebase, once it has ended. */
  async cleanUpRebase(): Promise<void> {
    if (!(await this.getOperation())) await fs.promises.rm(await this.getRebaseFolder(), { recursive: true, force: true });
  }

  /** Changes only the message of the last commit; staged changes stay staged. */
  async rewordHead(message: string): Promise<void> {
    await this.exec(['commit', '--amend', '--only', '--allow-empty', '-F', '-'], { input: message });
  }

  async amendStaged(): Promise<void> {
    await this.exec(['commit', '--amend', '--no-edit']);
  }

  /** Commits what is staged so that it can be joined with an older commit. Returns the new commit. */
  async commitFixup(hash: string): Promise<string> {
    await this.exec(['commit', '-q', `--fixup=${hash}`]);
    return (await this.getHead())!;
  }

  /** Moves the current branch. Uncommitted changes are kept, or git refuses. */
  async moveHead(hash: string, mode: 'soft' | 'mixed' | 'keep'): Promise<void> {
    await this.exec(['reset', '-q', `--${mode}`, hash, '--']);
  }

  /** Whether the current branch has merges that the given one does not. */
  async hasMergesSince(ref: string): Promise<boolean> {
    return !!(await this.exec(['rev-list', '--merges', '--max-count=1', `${ref}..HEAD`])).trim();
  }

  /** Subject and parents of commits, in the given order. */
  async getSubjects(hashes: string[]): Promise<{ hash: string; parents: string[]; subject: string }[]> {
    const out = await this.exec(['log', '--no-walk=unsorted', '-z', '--no-show-signature', '--format=%H%x00%P%x00%s', ...hashes, '--']);
    const fields = out.split('\0');
    return hashes.map((_, i) => ({ hash: fields[i * 3], parents: fields[i * 3 + 1].split(' ').filter(Boolean), subject: fields[i * 3 + 2] }));
  }

  /** Commits of all local branches by full name. */
  async getHeads(): Promise<Record<string, string>> {
    const lines = (await this.exec(['for-each-ref', '--format=%(objectname) %(refname)', 'refs/heads'])).split('\n').filter(Boolean);
    return Object.fromEntries(lines.map((line) => [line.slice(line.indexOf(' ') + 1), line.slice(0, line.indexOf(' '))]));
  }

  /** Moves a branch that is not checked out, unless it has moved since. */
  async moveBranch(fullName: string, from: string, to: string): Promise<void> {
    await this.exec(['update-ref', '-m', 'branchscope: undo', fullName, to, from]);
  }

  /** What last moved HEAD, e.g. `rebase (finish): returning to refs/heads/main`. */
  async getLastMove(): Promise<string> {
    return (await this.exec(['reflog', '-1', '--format=%gs']).catch(() => '')).trim();
  }
}
