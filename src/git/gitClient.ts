import type { BisectVerdict, GitOperation, GitRef, GitStash, ResetMode } from '../shared/messages';
import { readBisectTerms } from './bisect';
import {
  applyArgs,
  branchArgs,
  cherryPickArgs,
  fetchArgs,
  mergeArgs,
  pullArgs,
  pushArgs,
  rebaseArgs,
  resetArgs,
  revertArgs,
  stashArgs,
  tagArgs,
  type ApplyOptions,
  type FetchOptions,
  type MergeOptions,
  type PickOptions,
  type PlainRebaseOptions,
  type PullOptions,
  type PushTarget,
  type StashOptions,
} from './commands';
import { GitHistory } from './gitHistory';
import { GitError, safeName } from './run';

export class GitClient extends GitHistory {
  // ---- Commits ----

  async checkoutDetached(hash: string): Promise<void> {
    await this.exec(['checkout', '--detach', hash, '--']);
  }

  /** Applies commits in the given order. */
  async cherryPick(hashes: string[], options?: PickOptions): Promise<void> {
    await this.exec(cherryPickArgs(hashes, options));
  }

  async revert(hashes: string[], options?: PickOptions): Promise<void> {
    await this.exec(revertArgs(hashes, options));
  }

  async reset(hash: string, mode: ResetMode): Promise<void> {
    await this.exec(resetArgs(hash, mode));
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
  async rebase(ref: string, options?: PlainRebaseOptions): Promise<void> {
    await this.exec(rebaseArgs(ref, options));
  }

  async finishOperation(operation: GitOperation, action: 'continue' | 'skip' | 'abort'): Promise<void> {
    await this.exec([operation, `--${action}`]);
  }

  // ---- Bisect ----

  /** Checks out a commit in the middle, which the user then tests. */
  async startBisect(good: string, bad: string): Promise<void> {
    try {
      await this.exec(['bisect', 'start', bad, good, '--']);
    } catch (err) {
      // Git may already have written down that a bisect is under way.
      if ((await this.getStatus()).bisect) await this.stopBisect().catch(() => undefined);
      throw err;
    }
  }

  async markBisect(verdict: BisectVerdict, hash?: string): Promise<void> {
    const terms = await readBisectTerms(this);
    try {
      await this.exec(['bisect', verdict === 'skip' ? 'skip' : terms[verdict], ...(hash ? [hash] : [])]);
    } catch (err) {
      // This is a result, not a failure: the commit is one of those that could not be tested.
      if (!(err instanceof GitError && /only 'skip'ped commits left/.test(err.output))) throw err;
    }
  }

  /** Ends the search and goes back to where it was started. */
  async stopBisect(): Promise<void> {
    await this.exec(['bisect', 'reset']);
  }

  // ---- Patches ----

  /** Paths a patch changes, and whether it fits without merging. */
  async checkPatch(files: string[], reverse: boolean): Promise<{ paths: string[]; problem?: string }> {
    const options = reverse ? ['--reverse'] : [];
    const out = await this.exec(['apply', '--numstat', '-z', ...options, '--', ...files]);
    const paths = out.split('\0').flatMap((entry) => (/^[-\d]+\t[-\d]+\t./.test(entry) ? [entry.split('\t').slice(2).join('\t')] : []));
    try {
      await this.exec(['apply', '--check', ...options, '--', ...files]);
      return { paths };
    } catch (err) {
      return { paths, problem: (err as Error).message };
    }
  }

  async applyPatch(files: string[], options: ApplyOptions): Promise<void> {
    // Otherwise the cleaning up below would end something else.
    if (await this.getOperation()) throw new GitError('Finish or abort the current operation first.', '');
    try {
      await this.exec(applyArgs(files, options));
    } catch (err) {
      // Without conflicts there is nothing to resolve, so git should not go on waiting for that.
      const { operation, conflicts } = await this.getStatus();
      if (options.asCommits && operation === 'am' && conflicts === 0) await this.exec(['am', '--abort']);
      throw err;
    }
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
