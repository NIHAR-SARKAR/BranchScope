import type { GitClient } from './git/gitClient';
import { GitError } from './git/run';

const MAX_ENTRIES = 10;

/**
 * How to go back: `soft` and `mixed` mirror the reset or commit that is undone,
 * `keep` restores the files too, but never at the expense of uncommitted changes.
 */
export type UndoMode = 'soft' | 'mixed' | 'keep';

interface Position {
  /** Checked-out branch by its full name; undefined for a detached HEAD. */
  branch?: string;
  head: string;
  branches: Record<string, string>;
}

interface PendingEntry {
  title: string;
  mode: UndoMode;
  before: Position;
  /** Commit made only for this action, holding changes that were staged before it. */
  temporary?: string;
}

export interface UndoEntry {
  title: string;
  mode: UndoMode;
  branch?: string;
  before: string;
  after: string;
  /** Other branches that were moved along. */
  others: { name: string; before: string; after: string }[];
}

export interface UndoState {
  entries: UndoEntry[];
  /** Started, but possibly stopped by a conflict. */
  pending?: PendingEntry;
}

export interface UndoStorage {
  read(): UndoState | undefined;
  write(state: UndoState): Promise<void>;
}

/** Remembers where branches were before their history was changed. */
export class UndoHistory {
  /** An action is running, so what is stored does not describe the present yet. */
  private isActing = false;

  constructor(
    private readonly git: GitClient,
    private readonly storage: UndoStorage
  ) {}

  private get state(): UndoState {
    return this.storage.read() ?? { entries: [] };
  }

  private async getPosition(): Promise<Position | undefined> {
    const [head, branch, branches] = await Promise.all([this.git.getHead(), this.git.getCurrentBranch(), this.git.getHeads()]);
    return head ? { head, branch: branch && `refs/heads/${branch}`, branches } : undefined;
  }

  /** Runs an action during which nothing can be undone, and then completes its entry. */
  async track(action: () => Promise<void>): Promise<void> {
    this.isActing = true;
    try {
      await action();
    } finally {
      try {
        await this.settle();
      } finally {
        this.isActing = false;
      }
    }
  }

  /** Call before an action. Does nothing while a rebase or merge is under way, which counts as one action. */
  async begin(title: string, mode: UndoMode): Promise<void> {
    if (await this.git.getOperation()) return;
    await this.settle();
    const before = await this.getPosition();
    if (before) await this.storage.write({ ...this.state, pending: { title, mode, before } });
  }

  async setTemporaryCommit(hash: string): Promise<void> {
    const { entries, pending } = this.state;
    if (pending) await this.storage.write({ entries, pending: { ...pending, temporary: hash } });
  }

  /** Completes the entry of an action that has ended, here or in a terminal. */
  private async settle(): Promise<void> {
    const { entries, pending } = this.state;
    if (!pending || (await this.git.getOperation())) return;
    const now = await this.getPosition();

    if (now && pending.temporary && now.head === pending.temporary) {
      // The action was aborted: hand back the changes as they were, staged.
      await this.git.moveHead(pending.before.head, 'soft');
      await this.storage.write({ entries });
      return;
    }
    const entry = now && describeChange(pending, now);
    await this.storage.write({ entries: entry ? [...entries, entry].slice(-MAX_ENTRIES) : entries });
  }

  /** The action that can be undone right now, which needs the branch to be where the action left it. */
  async getLast(): Promise<UndoEntry | undefined> {
    const { pending, entries } = this.state;
    if (this.isActing || (!pending && entries.length === 0)) return undefined;
    if (await this.git.getOperation()) return undefined;
    // Ended in a terminal. If something else happened since, this can no longer be told apart from it.
    if (pending) {
      if (/^rebase\b/.test(await this.git.getLastMove())) await this.settle();
      else await this.storage.write({ entries });
    }
    const last = this.state.entries.at(-1);
    if (!last) return undefined;
    const [head, branch] = await Promise.all([this.git.getHead(), this.git.getCurrentBranch()]);
    return head === last.after && (branch && `refs/heads/${branch}`) === last.branch ? last : undefined;
  }

  /** Returns the names of branches that could not be moved back because they have changed since. */
  async undo(expected: UndoEntry): Promise<string[]> {
    const last = await this.getLast();
    if (!last || last.after !== expected.after || last.before !== expected.before) {
      throw new GitError('The branch has changed in the meantime, so this can no longer be undone.', '');
    }
    try {
      await this.git.moveHead(last.before, last.mode);
    } catch (err) {
      if (err instanceof GitError && /not uptodate|would be overwritten|unmerged/i.test(err.output)) {
        throw new GitError('Your uncommitted changes are in files that would have to change back. Commit or stash them first.', err.stderr);
      }
      throw err;
    }
    const failed: string[] = [];
    for (const { name, before, after } of last.others) {
      await this.git.moveBranch(name, after, before).catch(() => failed.push(name.replace('refs/heads/', '')));
    }
    await this.storage.write({ entries: this.state.entries.slice(0, -1) });
    return failed;
  }
}

function describeChange({ title, mode, before }: PendingEntry, now: Position): UndoEntry | undefined {
  // Rebasing another branch checks it out first, so compare that branch with itself.
  const previous = now.branch ? before.branches[now.branch] : before.branch ? undefined : before.head;
  if (!previous || previous === now.head) return undefined;
  const others = Object.entries(before.branches)
    .filter(([name, hash]) => name !== now.branch && now.branches[name] && now.branches[name] !== hash)
    .map(([name, hash]) => ({ name, before: hash, after: now.branches[name] }));
  return { title, mode, branch: now.branch, before: previous, after: now.head, others };
}
