import type { GitOperation, GitRef, GitStash, ResetMode } from '../shared/messages';
import {
  branchArgs,
  fetchArgs,
  mergeArgs,
  pullArgs,
  pushArgs,
  resetArgs,
  stashArgs,
  tagArgs,
  type FetchOptions,
  type MergeOptions,
  type PullOptions,
  type PushTarget,
  type StashOptions,
} from './commands';
import { GitWorkingTree } from './gitWorkingTree';
import { DETAIL_FORMAT, parseCommitHeader } from './parser';
import { GitError, safeName } from './run';

export class GitClient extends GitWorkingTree {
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
    await this.exec(resetArgs(hash, mode));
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

  // ---- Branches ----

  async checkoutBranch(name: string): Promise<void> {
    await this.exec(['checkout', safeName(name), '--']);
  }

  async checkoutRemoteBranch(ref: GitRef): Promise<void> {
    await this.exec(['checkout', '-b', safeName(ref.name), '--track', `${ref.remote}/${ref.name}`]);
  }

  async createBranch(name: string, hash: string, checkout = true): Promise<void> {
    await this.exec(branchArgs(name, hash, checkout));
  }

  async renameBranch(oldName: string, newName: string): Promise<void> {
    await this.exec(['branch', '-m', safeName(oldName), safeName(newName)]);
  }

  async deleteBranch(name: string, force = false): Promise<void> {
    await this.exec(['branch', force ? '-D' : '-d', safeName(name)]);
  }

  /** Merges a branch or a commit. Git repeats the given name in its message. */
  async merge(ref: string, options?: MergeOptions): Promise<void> {
    await this.exec(mergeArgs(ref, options));
  }

  /** Rebases the current branch, or checks out and rebases another one. */
  async rebase(ref: string, branch?: string): Promise<void> {
    await this.exec(['rebase', safeName(ref), ...(branch ? [safeName(branch)] : [])]);
  }

  async finishOperation(operation: GitOperation, action: 'continue' | 'skip' | 'abort'): Promise<void> {
    await this.exec([operation, `--${action}`]);
  }

  // ---- Tags ----

  async addTag(name: string, hash: string, message?: string): Promise<void> {
    await this.exec(tagArgs(name, hash, message));
  }

  async deleteTag(name: string): Promise<void> {
    await this.exec(['tag', '-d', safeName(name)]);
  }

  // ---- Stashes ----

  async stashChanges(options: StashOptions): Promise<void> {
    await this.exec(stashArgs(options));
  }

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

  async fetch(options?: FetchOptions, signal?: AbortSignal): Promise<void> {
    await this.exec(fetchArgs(options), { signal });
  }

  /** Updates a local branch that is not checked out from its remote counterpart. */
  async fetchIntoLocal(ref: GitRef, force: boolean, signal?: AbortSignal): Promise<void> {
    const refspec = `${force ? '+' : ''}refs/heads/${ref.name}:refs/heads/${ref.name}`;
    await this.exec(['fetch', safeName(ref.remote ?? ''), refspec], { signal });
  }

  async pull(options?: PullOptions, signal?: AbortSignal): Promise<void> {
    await this.exec(pullArgs(options), { signal });
  }

  async push(target: PushTarget, signal?: AbortSignal): Promise<void> {
    await this.exec(pushArgs(target), { signal });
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
