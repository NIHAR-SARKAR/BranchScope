import * as vscode from 'vscode';
import { GitError, type GitClient } from './git/gitClient';
import { buildPullRequestUrl, buildRemoteCommitUrl } from './git/remoteUrl';
import type { GitBranch, GitRef, GitStash, ResetMode, WebToExtMessage } from './shared/messages';

const short = (hash: string) => hash.slice(0, 7);

const nameOf = (ref: GitRef) => (ref.remote ? `${ref.remote}/${ref.name}` : ref.name);

function askUrl(value = ''): Thenable<string | undefined> {
  return vscode.window.showInputBox({
    prompt: 'URL of the remote',
    value,
    validateInput: (v) => (!v.trim() || v.startsWith('-') ? 'Enter a URL or path.' : undefined),
  });
}

async function confirm(message: string, detail: string, action: string): Promise<boolean> {
  return (await vscode.window.showWarningMessage(message, { modal: true, detail }, action)) === action;
}

/** Follows git's rules closely enough to give feedback while typing; git has the last word. */
export function refNameError(value: string): string | undefined {
  if (!value.trim()) return 'Enter a name.';
  if (
    /[\s~^:?*[\\\x00-\x1f\x7f]|\.\.|@\{|\/\/|\/\.|\.lock(\/|$)/.test(value) ||
    /^[-./]|[./]$|^@$/.test(value)
  ) {
    return 'This is not a valid Git name.';
  }
  return undefined;
}

function askName(prompt: string, value = ''): Thenable<string | undefined> {
  return vscode.window.showInputBox({ prompt, value, validateInput: refNameError });
}

/**
 * Runs the Git actions offered by the graph. Each asks for whatever input or
 * confirmation it needs first; dismissing a prompt always cancels the action.
 */
export class Operations {
  private running = false;

  constructor(
    private readonly git: GitClient,
    private readonly onFinished: () => void
  ) {}

  /** Returns false when the message is not a Git action. */
  async handle(message: WebToExtMessage): Promise<boolean> {
    switch (message.type) {
      case 'checkoutCommit':
        await this.checkoutCommit(message.payload.hash);
        return true;
      case 'createBranch':
        await this.createBranch(message.payload.hash);
        return true;
      case 'cherryPick':
        await this.pickOrRevert('cherry-pick', message.payload.hash);
        return true;
      case 'revert':
        await this.pickOrRevert('revert', message.payload.hash);
        return true;
      case 'reset':
        await this.reset(message.payload.hash, message.payload.mode);
        return true;
      case 'addTag':
        await this.addTag(message.payload.hash);
        return true;
      case 'deleteTag':
        await this.deleteTag(message.payload.name);
        return true;
      case 'checkoutBranch':
        await this.checkoutBranch(message.payload.ref);
        return true;
      case 'mergeBranch':
        await this.merge(message.payload.ref);
        return true;
      case 'rebaseOnto':
        await this.rebase(message.payload.ref);
        return true;
      case 'renameBranch':
        await this.renameBranch(message.payload.name);
        return true;
      case 'deleteBranch':
        await this.deleteBranch(message.payload.name);
        return true;
      case 'stashApply':
        await this.run('Applying stash', () => this.git.stash('apply', message.payload.stash));
        return true;
      case 'stashPop':
        await this.run('Popping stash', () => this.git.stash('pop', message.payload.stash));
        return true;
      case 'stashDrop':
        if (await confirm(`Drop "${message.payload.stash.message}"?`, 'The stashed changes will be lost.', 'Drop Stash')) {
          await this.run('Dropping stash', () => this.git.stash('drop', message.payload.stash));
        }
        return true;
      case 'stashBranch':
        await this.stashBranch(message.payload.stash);
        return true;
      case 'mergeCommit':
        if (await confirm(`Merge commit ${short(message.payload.hash)} into ${await this.currentName()}?`, '', 'Merge')) {
          await this.run('Merging', () => this.git.mergeCommit(message.payload.hash));
        }
        return true;
      case 'dropCommit':
        await this.dropCommit(message.payload.hash);
        return true;
      case 'pushTag':
        await this.pushTag(message.payload.name);
        return true;
      case 'pushBranch':
        await this.pushBranch(message.payload.name);
        return true;
      case 'createPullRequest':
        await this.createPullRequest(message.payload.name);
        return true;
      case 'pullBranch':
        await this.pullBranch(message.payload.ref);
        return true;
      case 'fetchIntoLocal':
        await this.fetchIntoLocal(message.payload.ref);
        return true;
      case 'deleteRemoteBranch':
        await this.deleteRemoteBranch(message.payload.ref);
        return true;
      case 'combineBranches':
        await this.combineBranches(message.payload.source, message.payload.target);
        return true;
      case 'stashChanges':
        await this.stashChanges();
        return true;
      case 'discardChanges':
        await this.discardChanges();
        return true;
      case 'cleanUntracked':
        if (await confirm('Delete all untracked files and folders?', 'They are not in Git, so they cannot be recovered. Ignored files are kept.', 'Delete')) {
          await this.run('Deleting untracked files', () => this.git.cleanUntracked());
        }
        return true;
      case 'manageRemotes':
        await this.manageRemotes();
        return true;
      case 'fetch':
        await this.fetch();
        return true;
      case 'pull':
        await this.pull();
        return true;
      case 'push':
        await this.push();
        return true;
      case 'continueOperation':
        await this.finish('continue');
        return true;
      case 'skipOperation':
        await this.finish('skip');
        return true;
      case 'abortOperation':
        await this.finish('abort');
        return true;
      default:
        return false;
    }
  }

  async fetch(): Promise<void> {
    const config = vscode.workspace.getConfiguration('branchscope');
    const options = { prune: config.get('fetchPrune', false), pruneTags: config.get('fetchPruneTags', false) };
    await this.run('Fetching', (signal) => this.git.fetch(options, signal), true);
  }

  async pull(): Promise<void> {
    await this.run('Pulling', (signal) => this.git.pull(undefined, signal), true);
  }

  async push(): Promise<void> {
    const branch = (await this.git.getRefs()).branches.find((b) => b.current);
    if (branch) await this.pushTo(branch, false);
    else void vscode.window.showWarningMessage('BranchScope: Check out a branch before pushing.');
  }

  private async pushBranch(name: string): Promise<void> {
    const branch = (await this.git.getRefs()).branches.find((b) => b.type === 'head' && b.name === name);
    if (!branch) return;
    const choice = await vscode.window.showQuickPick(
      [
        { label: 'Push', description: '', force: false },
        { label: 'Force push', description: 'replaces the remote branch, unless it has commits you have not fetched', force: true },
      ],
      { placeHolder: `Push "${name}"` }
    );
    if (!choice) return;
    if (choice.force && !(await confirm(`Force push "${name}"?`, 'Commits on the remote branch may be lost.', 'Force Push'))) return;
    await this.pushTo(branch, choice.force);
  }

  private async pushTo(branch: GitBranch, force: boolean): Promise<void> {
    const remotes = await this.git.getRemotes();
    const upstreamRemote = remotes
      .filter((r) => branch.upstream?.startsWith(`${r}/`))
      .sort((a, b) => b.length - a.length)[0];
    if (branch.upstream && upstreamRemote) {
      const remoteBranch = branch.upstream.slice(upstreamRemote.length + 1);
      await this.run(
        `Pushing ${branch.name}`,
        (signal) => this.git.push({ remote: upstreamRemote, branch: branch.name, remoteBranch, force }, signal),
        true
      );
      return;
    }
    const remote = await this.chooseRemote(`"${branch.name}" has no upstream branch. Where should it be published?`, true);
    if (!remote) return;
    await this.run(
      `Publishing ${branch.name}`,
      (signal) => this.git.push({ remote, branch: branch.name, force, setUpstream: true }, signal),
      true
    );
  }

  /** Asks only when there is a choice, unless `always` is set. */
  private async chooseRemote(placeHolder: string, always = false): Promise<string | undefined> {
    const remotes = await this.git.getRemotes();
    if (remotes.length === 0) {
      void vscode.window.showWarningMessage('BranchScope: This repository has no remote.');
      return undefined;
    }
    if (remotes.length === 1 && !always) return remotes[0];
    return vscode.window.showQuickPick(remotes, { placeHolder });
  }

  private async pushTag(name: string): Promise<void> {
    const remote = await this.chooseRemote(`Remote to push tag "${name}" to`);
    if (remote) await this.run(`Pushing tag ${name}`, (signal) => this.git.pushTag(remote, name, signal), true);
  }

  private async pullBranch(ref: GitRef): Promise<void> {
    if (await confirm(`Pull "${nameOf(ref)}" into ${await this.currentName()}?`, '', 'Pull')) {
      await this.run(`Pulling ${nameOf(ref)}`, (signal) => this.git.pull(ref, signal), true);
    }
  }

  private async fetchIntoLocal(ref: GitRef): Promise<void> {
    const choice = await vscode.window.showQuickPick(
      [
        { label: 'Fast-forward only', description: 'keeps local commits', force: false },
        { label: 'Overwrite', description: 'makes the local branch identical to the remote one', force: true },
      ],
      { placeHolder: `Fetch "${nameOf(ref)}" into local branch "${ref.name}"` }
    );
    if (!choice) return;
    if (choice.force && !(await confirm(`Overwrite local branch "${ref.name}"?`, 'Commits that are only on the local branch may be lost.', 'Overwrite'))) return;
    await this.run(`Fetching ${nameOf(ref)}`, (signal) => this.git.fetchIntoLocal(ref, choice.force, signal), true);
  }

  private async deleteRemoteBranch(ref: GitRef): Promise<void> {
    if (await confirm(`Delete "${ref.name}" on ${ref.remote}?`, 'The branch is deleted for everyone who uses this remote.', 'Delete Remote Branch')) {
      await this.run(`Deleting ${nameOf(ref)}`, (signal) => this.git.deleteOnRemote(ref.remote!, `refs/heads/${ref.name}`, signal), true);
    }
  }

  private async createPullRequest(name: string): Promise<void> {
    const branch = (await this.git.getRefs()).branches.find((b) => b.type === 'head' && b.name === name);
    const remotes = await this.git.getRemotes();
    const remote = remotes.find((r) => branch?.upstream?.startsWith(`${r}/`)) ?? (await this.chooseRemote('Remote to open the pull request on'));
    if (!remote) return;
    const template = vscode.workspace.getConfiguration('branchscope').get('pullRequestUrl', '');
    const url = buildPullRequestUrl((await this.git.getRemoteUrl(remote)) ?? '', name, template);
    if (!url || !/^https?:\/\//i.test(url)) {
      void vscode.window.showWarningMessage('BranchScope: This remote has no web page for pull requests.');
      return;
    }
    if (!branch?.upstream) {
      const push = 'Push and Continue';
      const choice = await vscode.window.showWarningMessage(
        `"${name}" is not on ${remote} yet.`,
        { modal: true, detail: 'A pull request needs the branch on the remote.' },
        push
      );
      if (choice !== push) return;
      if (!(await this.run(`Publishing ${name}`, (signal) => this.git.push({ remote, branch: name, setUpstream: true }, signal), true))) return;
    }
    await vscode.env.openExternal(vscode.Uri.parse(url));
  }

  /** Offers what makes sense after dragging one branch onto another. */
  private async combineBranches(source: GitRef, target: GitRef): Promise<void> {
    const [from, to] = [nameOf(source), nameOf(target)];
    const choices = [];
    if (target.type === 'head') {
      choices.push({ label: `Merge ${from} into ${to}`, description: 'fast-forward when possible', action: 'merge' as const });
    }
    if (source.type === 'head') {
      choices.push({ label: `Rebase ${from} onto ${to}`, description: `rewrites the commits of ${from}`, action: 'rebase' as const });
    }
    if (choices.length === 0) {
      void vscode.window.showInformationMessage('BranchScope: Drop onto, or drag, a local branch to merge or rebase.');
      return;
    }
    const choice = await vscode.window.showQuickPick(choices, { placeHolder: `${from} → ${to}` });
    if (!choice) return;
    if (choice.action === 'rebase') {
      await this.run(choice.label, () => this.git.rebase(target.fullName, source.name));
      return;
    }
    await this.run(choice.label, async () => {
      if ((await this.git.getCurrentBranch()) !== target.name) await this.git.checkoutBranch(target.name);
      await this.git.merge(source.fullName);
    });
  }

  private async dropCommit(hash: string): Promise<void> {
    if (await confirm(`Drop commit ${short(hash)}?`, `Its changes are removed from ${await this.currentName()}, and all later commits are rewritten.`, 'Drop Commit')) {
      await this.run(`Dropping ${short(hash)}`, () => this.git.dropCommit(hash));
    }
  }

  private async stashChanges(): Promise<void> {
    const kind = await vscode.window.showQuickPick(['Stash all changes', 'Stash tracked files only'], { placeHolder: 'What should be stashed?' });
    if (!kind) return;
    const message = await vscode.window.showInputBox({ prompt: 'Stash message (optional)' });
    if (message === undefined) return;
    await this.run('Stashing', () => this.git.stashChanges(message.trim(), kind === 'Stash all changes'));
  }

  private async discardChanges(): Promise<void> {
    if (await confirm('Discard all uncommitted changes?', 'Changes to tracked files, staged or not, will be permanently lost.', 'Discard Changes')) {
      await this.run('Discarding changes', () => this.git.reset('HEAD', 'hard'));
    }
  }

  private async stashBranch(stash: GitStash): Promise<void> {
    const name = await askName('Name of the branch to create from the stash');
    if (name) await this.run(`Creating branch ${name}`, () => this.git.stashBranch(name, stash));
  }

  async manageRemotes(): Promise<void> {
    const add = '$(add) Add remote…';
    const names = await this.git.getRemotes();
    const picked = await vscode.window.showQuickPick([...names, add], { placeHolder: 'Remotes' });
    if (!picked) return;
    if (picked === add) {
      const name = await askName('Name of the remote', names.length ? '' : 'origin');
      const url = name && (await askUrl());
      if (name && url) await this.run(`Adding ${name}`, () => this.git.addRemote(name, url));
      return;
    }
    const action = await vscode.window.showQuickPick(['Change URL', 'Rename', 'Prune deleted branches', 'Remove'], { placeHolder: picked });
    if (action === 'Change URL') {
      const url = await askUrl(await this.git.getRemoteUrl(picked));
      if (url) await this.run(`Updating ${picked}`, () => this.git.setRemoteUrl(picked, url));
    } else if (action === 'Rename') {
      const name = await askName(`New name for "${picked}"`, picked);
      if (name && name !== picked) await this.run(`Renaming ${picked}`, () => this.git.renameRemote(picked, name));
    } else if (action === 'Prune deleted branches') {
      await this.run(`Pruning ${picked}`, (signal) => this.git.pruneRemote(picked, signal), true);
    } else if (action === 'Remove') {
      if (await confirm(`Remove remote "${picked}"?`, 'Its remote branches disappear from this repository. Nothing is deleted on the server.', 'Remove')) {
        await this.run(`Removing ${picked}`, () => this.git.removeRemote(picked));
      }
    }
  }

  async addTag(hash: string): Promise<void> {
    const name = await askName(`Name of the tag on ${hash === 'HEAD' ? 'HEAD' : short(hash)}`);
    if (!name) return;
    const kind = await vscode.window.showQuickPick(['Lightweight', 'Annotated'], { placeHolder: 'Tag type' });
    if (!kind) return;
    let message: string | undefined;
    if (kind === 'Annotated') {
      message = await vscode.window.showInputBox({
        prompt: 'Tag message',
        validateInput: (v) => (v.trim() ? undefined : 'Enter a message.'),
      });
      if (!message) return;
    }
    await this.run(`Creating tag ${name}`, () => this.git.addTag(name, hash, message));
  }

  async pickAndDeleteTag(): Promise<void> {
    const { tags } = await this.git.getRefs();
    if (tags.length === 0) {
      void vscode.window.showInformationMessage('BranchScope: This repository has no tags.');
      return;
    }
    const name = await vscode.window.showQuickPick(
      tags.map((t) => t.name),
      { placeHolder: 'Tag to delete' }
    );
    if (name) await this.deleteTag(name);
  }

  private async deleteTag(name: string): Promise<void> {
    const local = 'Delete Tag';
    const everywhere = 'Delete Here and on Remote';
    const hasRemote = (await this.git.getRemotes()).length > 0;
    const choice = await vscode.window.showWarningMessage(
      `Delete tag "${name}"?`,
      { modal: true },
      ...(hasRemote ? [local, everywhere] : [local])
    );
    if (!choice) return;
    const remote = choice === everywhere ? await this.chooseRemote('Remote to delete the tag from') : undefined;
    if (choice === everywhere && !remote) return;
    await this.run(
      `Deleting tag ${name}`,
      async (signal) => {
        if (remote) await this.git.deleteOnRemote(remote, `refs/tags/${name}`, signal);
        await this.git.deleteTag(name);
      },
      !!remote
    );
  }

  private async checkoutCommit(hash: string): Promise<void> {
    // Prefer a branch: checking out the bare commit detaches HEAD.
    const refs = (await this.git.getRefs()).byCommit.get(hash) ?? [];
    const branches = refs.filter((r) => r.type === 'head');
    const detach = `Commit ${short(hash)}`;
    const choice = await vscode.window.showQuickPick(
      [
        ...branches.map((ref) => ({ label: ref.name, description: 'branch', ref: ref as GitRef | undefined })),
        { label: detach, description: 'detached HEAD: new commits will not belong to a branch', ref: undefined },
      ],
      { placeHolder: 'What do you want to check out?' }
    );
    if (!choice) return;
    if (choice.ref) await this.checkoutBranch(choice.ref);
    else await this.run(`Checking out ${short(hash)}`, () => this.git.checkoutDetached(hash));
  }

  private async checkoutBranch(ref: GitRef): Promise<void> {
    await this.run(`Checking out ${ref.name}`, async () => {
      if (ref.type === 'remote') {
        const { branches } = await this.git.getRefs();
        if (!branches.some((b) => b.type === 'head' && b.name === ref.name)) {
          await this.git.checkoutRemoteBranch(ref);
          return;
        }
      }
      await this.git.checkoutBranch(ref.name);
    });
  }

  private async createBranch(hash: string): Promise<void> {
    const name = await askName(`Name of the new branch at ${short(hash)}`);
    if (name) await this.run(`Creating branch ${name}`, () => this.git.createBranch(name, hash));
  }

  private async renameBranch(oldName: string): Promise<void> {
    const name = await askName(`New name for "${oldName}"`, oldName);
    if (name && name !== oldName) {
      await this.run(`Renaming ${oldName}`, () => this.git.renameBranch(oldName, name));
    }
  }

  private async deleteBranch(name: string): Promise<void> {
    if (!(await confirm(`Delete branch "${name}"?`, 'Only the local branch is deleted.', 'Delete Branch'))) return;
    let unmerged = false;
    await this.run(`Deleting ${name}`, async () => {
      try {
        await this.git.deleteBranch(name);
      } catch (err) {
        if (!(err instanceof GitError) || !err.stderr.includes('not fully merged')) throw err;
        unmerged = true;
      }
    });
    if (
      unmerged &&
      (await confirm(`"${name}" is not fully merged.`, 'Commits that are only on this branch may be lost.', 'Delete Anyway'))
    ) {
      await this.run(`Deleting ${name}`, () => this.git.deleteBranch(name, true));
    }
  }

  private async merge(ref: GitRef): Promise<void> {
    const name = nameOf(ref);
    const choice = await vscode.window.showQuickPick(
      [
        { label: 'Merge', description: 'fast-forward when possible', noFastForward: false },
        { label: 'Merge with a merge commit', description: '--no-ff', noFastForward: true },
      ],
      { placeHolder: `Merge "${name}" into ${await this.currentName()}` }
    );
    if (choice) await this.run(`Merging ${name}`, () => this.git.merge(ref.fullName, choice.noFastForward));
  }

  private async rebase(ref: GitRef): Promise<void> {
    const name = nameOf(ref);
    const current = await this.currentName();
    if (await confirm(`Rebase ${current} onto "${name}"?`, 'This rewrites the commits that are not on the target branch.', 'Rebase')) {
      await this.run(`Rebasing onto ${name}`, () => this.git.rebase(ref.fullName));
    }
  }

  private async currentName(): Promise<string> {
    const branch = await this.git.getCurrentBranch();
    return branch ? `"${branch}"` : 'the detached HEAD';
  }

  private async pickOrRevert(kind: 'cherry-pick' | 'revert', hash: string): Promise<void> {
    const { parents } = await this.git.getCommitDetail(hash);
    let mainline: number | undefined;
    if (parents.length > 1) {
      const choice = await vscode.window.showQuickPick(
        parents.map((parent, i) => ({
          label: `Parent ${i + 1}: ${short(parent)}`,
          description: i === 0 ? 'the branch that was merged into' : undefined,
          mainline: i + 1,
        })),
        { placeHolder: 'This is a merge commit. Which parent should its changes be compared with?' }
      );
      if (!choice) return;
      mainline = choice.mainline;
    }
    if (kind === 'revert') {
      await this.run(`Reverting ${short(hash)}`, () => this.git.revert(hash, mainline));
    } else {
      await this.run(`Cherry-picking ${short(hash)}`, () => this.git.cherryPick(hash, mainline));
    }
  }

  private async reset(hash: string, mode: ResetMode): Promise<void> {
    const [current, status] = await Promise.all([this.currentName(), this.git.getStatus()]);
    const effect = {
      soft: 'Changes from the removed commits stay staged.',
      mixed: 'Changes from the removed commits stay in your files, unstaged.',
      hard:
        status.changes > 0
          ? `Your ${status.changes} uncommitted change(s) will be permanently lost.`
          : 'Your files will be changed to match that commit.',
    }[mode];
    if (await confirm(`Reset ${current} to ${short(hash)} (${mode})?`, effect, `Reset ${mode[0].toUpperCase()}${mode.slice(1)}`)) {
      await this.run(`Resetting to ${short(hash)}`, () => this.git.reset(hash, mode));
    }
  }

  private async finish(action: 'continue' | 'skip' | 'abort'): Promise<void> {
    const operation = await this.git.getOperation();
    if (!operation) {
      this.onFinished();
      return;
    }
    if (
      action === 'abort' &&
      !(await confirm(`Abort the ${operation}?`, 'Conflict resolutions made so far will be lost.', `Abort`))
    ) {
      return;
    }
    await this.run(`${operation}: ${action}`, () => this.git.finishOperation(operation, action));
  }

  /** Runs one Git action at a time, reports failures, and always refreshes afterwards. Returns whether it succeeded. */
  private async run(title: string, action: (signal: AbortSignal) => Promise<void>, cancellable = false): Promise<boolean> {
    if (this.running) {
      void vscode.window.showWarningMessage('BranchScope: Another Git action is still running.');
      return false;
    }
    this.running = true;
    const controller = new AbortController();
    try {
      await vscode.window.withProgress(
        {
          location: cancellable ? vscode.ProgressLocation.Notification : vscode.ProgressLocation.Window,
          title: `BranchScope: ${title}`,
          cancellable,
        },
        (_progress, token) => {
          token.onCancellationRequested(() => controller.abort());
          return action(controller.signal);
        }
      );
      return true;
    } catch (err) {
      if (!controller.signal.aborted) await this.reportFailure(err as Error);
      return false;
    } finally {
      this.running = false;
      this.onFinished();
    }
  }

  private async reportFailure(err: Error): Promise<void> {
    const { operation, conflicts } = await this.git.getStatus().catch(() => ({ operation: undefined, conflicts: 0 }));
    if (operation && conflicts > 0) {
      void vscode.window.showWarningMessage(
        `BranchScope: The ${operation} stopped with ${conflicts} conflicted file(s). Resolve and stage them in Source Control, then choose Continue in the graph.`
      );
    } else {
      void vscode.window.showErrorMessage(`BranchScope: ${err.message}`);
    }
  }
}

export async function openCommitOnRemote(git: GitClient, hash: string): Promise<void> {
  const remoteUrl = await git.getRemoteUrl();
  const url = remoteUrl && buildRemoteCommitUrl(remoteUrl, hash);
  if (!url) {
    void vscode.window.showWarningMessage(
      remoteUrl ? 'BranchScope: This remote has no web page.' : 'BranchScope: This repository has no remote.'
    );
    return;
  }
  await vscode.env.openExternal(vscode.Uri.parse(url));
}
