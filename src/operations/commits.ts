import * as vscode from 'vscode';
import { formatCommand, resetArgs } from '../git/commands';
import { operationNames, UNCOMMITTED, type GitRef, type ResetMode } from '../shared/messages';
import type { BranchOperations } from './branches';
import { confirm, short, type Runner } from './runner';

export class CommitOperations {
  constructor(
    private readonly runner: Runner,
    private readonly branches: BranchOperations
  ) {}

  private get git() {
    return this.runner.git;
  }

  async checkout(hash: string): Promise<void> {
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
    if (choice.ref) await this.branches.checkout(choice.ref);
    else await this.runner.run(`Checking out ${short(hash)}`, () => this.git.checkoutDetached(hash));
  }

  async reset(hash: string): Promise<void> {
    const [current, status] = await Promise.all([this.runner.currentName(), this.git.getStatus()]);
    const values = await this.runner.host.ask({
      title: `Reset ${current} to ${short(hash)}`,
      action: 'Reset',
      fields: [
        {
          kind: 'radio',
          name: 'mode',
          label: 'Changes from the removed commits',
          value: 'mixed',
          options: [
            { value: 'soft', label: 'Soft', hint: 'Stay in your files, staged' },
            { value: 'mixed', label: 'Mixed', hint: 'Stay in your files, not staged' },
            { value: 'hard', label: 'Hard', hint: 'Are removed from your files' },
          ],
        },
      ],
      check: ({ mode }) => ({
        command: formatCommand(resetArgs(short(hash), mode as ResetMode)),
        warning:
          mode !== 'hard'
            ? undefined
            : status.changes > 0
              ? `Your ${status.changes} uncommitted change${status.changes === 1 ? '' : 's'} will be permanently lost.`
              : 'Your files will be changed to match that commit.',
      }),
    });
    if (!values) return;
    const mode = values.mode as ResetMode;
    await this.runner.runRewrite(`Reset to ${short(hash)}`, mode === 'hard' ? 'keep' : mode, () => this.git.reset(hash, mode));
  }

  /** Ends a merge, rebase, cherry-pick or revert that has stopped. */
  async finish(action: 'continue' | 'skip' | 'abort'): Promise<void> {
    const operation = await this.git.getOperation();
    if (!operation) {
      this.runner.host.onFinished();
      return;
    }
    if (
      action === 'abort' &&
      !(await confirm(`Abort the ${operationNames[operation]}?`, 'Conflict resolutions made so far will be lost.', `Abort`))
    ) {
      return;
    }
    if (operation === 'rebase' && action === 'continue') {
      const { unstaged } = await this.git.getWorkingTree();
      if (unstaged.some((f) => f.status !== 'U')) {
        void vscode.window.showWarningMessage('BranchScope: Stage or discard your changes first. Only staged changes become part of the commit.');
        this.runner.host.open(UNCOMMITTED);
        return;
      }
    }
    await this.runner.run(`${operationNames[operation]}: ${action}`, () => this.runner.watchRewrite(() => this.git.finishOperation(operation, action)));
  }
}
