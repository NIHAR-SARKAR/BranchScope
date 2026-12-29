import * as vscode from 'vscode';
import type { GitClient } from '../git/gitClient';
import { buildRemoteCommitUrl } from '../git/remoteUrl';
import type { WebToExtMessage } from '../shared/messages';
import { UndoHistory, type UndoStorage } from '../undo';
import { BisectOperations } from './bisect';
import { BranchOperations } from './branches';
import { CommitOperations } from './commits';
import { FileOperations } from './files';
import { HistoryOperations } from './history';
import { PatchOperations } from './patches';
import { RemoteOperations } from './remotes';
import { Runner, short, type Host } from './runner';
import { TagAndStashOperations } from './tagsAndStashes';
import { WorkingTreeOperations } from './workingTree';

/**
 * The Git actions offered by the graph. Each asks for whatever input or
 * confirmation it needs first; dismissing a prompt always cancels the action.
 */
export class Operations {
  readonly bisect: BisectOperations;
  readonly branches: BranchOperations;
  readonly commits: CommitOperations;
  readonly files: FileOperations;
  readonly history: HistoryOperations;
  readonly patches: PatchOperations;
  readonly remotes: RemoteOperations;
  readonly tagsAndStashes: TagAndStashOperations;
  readonly workingTree: WorkingTreeOperations;

  readonly undoHistory: UndoHistory;
  /** Wait for this before reading the uncommitted files, or some of the user's clicks are missing from the result. */
  readonly whenFilesSettle: () => Promise<void>;

  constructor(git: GitClient, host: Host, undoStorage: UndoStorage) {
    this.undoHistory = new UndoHistory(git, undoStorage);
    const runner = new Runner(git, host, this.undoHistory);
    this.whenFilesSettle = () => runner.whenQuickActionsEnd();
    this.bisect = new BisectOperations(runner);
    this.files = new FileOperations(runner);
    this.patches = new PatchOperations(runner);
    this.branches = new BranchOperations(runner);
    this.commits = new CommitOperations(runner, this.branches);
    this.history = new HistoryOperations(runner);
    this.remotes = new RemoteOperations(runner);
    this.tagsAndStashes = new TagAndStashOperations(runner, this.remotes);
    this.workingTree = new WorkingTreeOperations(runner, this.remotes);
  }

  async handle(message: WebToExtMessage): Promise<void> {
    const { bisect, branches, commits, files, history, patches, remotes, tagsAndStashes, workingTree } = this;
    switch (message.type) {
      case 'checkoutCommit':
        return commits.checkout(message.payload.hash);
      case 'reset':
        return commits.reset(message.payload.hash);
      case 'continueOperation':
        return commits.finish('continue');
      case 'skipOperation':
        return commits.finish('skip');
      case 'abortOperation':
        return commits.finish('abort');

      case 'cherryPick':
        return history.pickOrRevert('cherry-pick', message.payload.hashes);
      case 'revert':
        return history.pickOrRevert('revert', message.payload.hashes);
      case 'reword':
        return history.reword(message.payload.hash);
      case 'combineCommits':
        return history.combine(message.payload.hashes);
      case 'fixup':
        return history.fixup(message.payload.hash);
      case 'dropCommit':
        return history.drop(message.payload.hash);
      case 'planRebase':
        return history.plan(message.payload.hash);
      case 'startRebase':
        return history.start(message.payload.plan, message.payload.steps, message.payload);
      case 'rebaseOnto':
        return history.rebaseOnto(message.payload.ref);
      case 'undo':
        return history.undo();

      case 'startBisect':
        return bisect.start(message.payload.good, message.payload.bad);
      case 'markBisect':
        return bisect.mark(message.payload.verdict, message.payload.hash);
      case 'stopBisect':
        return bisect.stop();

      case 'saveFileAs':
        return files.saveAs(message.payload.hash, message.payload.path);
      case 'restoreFile':
        return files.restore(message.payload.from, message.payload.to, message.payload.file, message.payload.side);
      case 'goToCommit':
        return files.goTo(message.payload.text);
      case 'createPatch':
        return patches.create(message.payload.hashes);
      case 'applyPatch':
        return patches.apply();

      case 'createBranch':
        return branches.create(message.payload.hash);
      case 'checkoutBranch':
        return branches.checkout(message.payload.ref);
      case 'mergeBranch':
        return branches.mergeBranch(message.payload.ref);
      case 'mergeCommit':
        return branches.merge(message.payload.hash, `commit ${short(message.payload.hash)}`);
      case 'renameBranch':
        return branches.rename(message.payload.name);
      case 'deleteBranch':
        return branches.delete(message.payload.name);
      case 'combineBranches':
        return branches.combine(message.payload.source, message.payload.target);

      case 'fetch':
        return remotes.fetch();
      case 'fetchWithOptions':
        return remotes.fetchWithOptions();
      case 'fetchIntoLocal':
        return remotes.fetchIntoLocal(message.payload.ref);
      case 'pull':
        return remotes.pull();
      case 'pullWithOptions':
        return remotes.pullWithOptions();
      case 'pullBranch':
        return remotes.pullWithOptions(message.payload.ref);
      case 'push':
        return remotes.push();
      case 'pushBranch':
        return remotes.pushWithOptions(message.payload.name);
      case 'pushTag':
        return remotes.pushTag(message.payload.name);
      case 'deleteRemoteBranch':
        return remotes.deleteBranch(message.payload.ref);
      case 'createPullRequest':
        return remotes.createPullRequest(message.payload.name);
      case 'manageRemotes':
        return remotes.manage();

      case 'addTag':
        return tagsAndStashes.addTag(message.payload.hash);
      case 'deleteTag':
        return tagsAndStashes.deleteTag(message.payload.name);
      case 'stashChanges':
        return tagsAndStashes.stashChanges();
      case 'stashApply':
        return tagsAndStashes.applyStash('apply', message.payload.stash);
      case 'stashPop':
        return tagsAndStashes.applyStash('pop', message.payload.stash);
      case 'stashDrop':
        return tagsAndStashes.dropStash(message.payload.stash);
      case 'stashBranch':
        return tagsAndStashes.branchFromStash(message.payload.stash);

      case 'stage':
        return workingTree.stage(message.payload.files);
      case 'unstage':
        return workingTree.unstage(message.payload.files);
      case 'discardFiles':
        return workingTree.discardFiles(message.payload.files);
      case 'ignore':
        return workingTree.ignore(message.payload.pattern);
      case 'resolveConflicts':
        return workingTree.resolve(message.payload.files, message.payload.using);
      case 'commit':
        return workingTree.commit(message.payload.options, message.payload.stage, message.payload.push);
      case 'discardChanges':
        return workingTree.discardAll();
      case 'cleanUntracked':
        return workingTree.clean();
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
