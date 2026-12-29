import * as vscode from 'vscode';
import { formatCommand, resetArgs } from '../git/commands';
import type { GitRef, ResetMode } from '../shared/messages';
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

  async pickOrRevert(kind: 'cherry-pick' | 'revert', hash: string): Promise<void> {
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
      await this.runner.run(`Reverting ${short(hash)}`, () => this.git.revert(hash, mainline));
    } else {
      await this.runner.run(`Cherry-picking ${short(hash)}`, () => this.git.cherryPick(hash, mainline));
    }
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
    if (values) await this.runner.run(`Resetting to ${short(hash)}`, () => this.git.reset(hash, values.mode as ResetMode));
  }

  async drop(hash: string): Promise<void> {
    const detail = `Its changes are removed from ${await this.runner.currentName()}, and all later commits are rewritten.`;
    if (await confirm(`Drop commit ${short(hash)}?`, detail, 'Drop Commit')) {
      await this.runner.run(`Dropping ${short(hash)}`, () => this.git.dropCommit(hash));
    }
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
      !(await confirm(`Abort the ${operation}?`, 'Conflict resolutions made so far will be lost.', `Abort`))
    ) {
      return;
    }
    await this.runner.run(`${operation}: ${action}`, () => this.git.finishOperation(operation, action));
  }
}
