import * as vscode from 'vscode';
import { branchArgs, formatCommand, mergeArgs, type MergeOptions } from '../git/commands';
import { GitError } from '../git/run';
import { UNCOMMITTED, type GitRef } from '../shared/messages';
import { confirm, nameOf, refNameError, short, type Runner } from './runner';

export class BranchOperations {
  constructor(private readonly runner: Runner) {}

  private get git() {
    return this.runner.git;
  }

  async checkout(ref: GitRef): Promise<void> {
    await this.runner.run(`Checking out ${ref.name}`, async () => {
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

  async create(hash: string): Promise<void> {
    const values = await this.runner.host.ask({
      title: `Create Branch at ${short(hash)}`,
      action: 'Create Branch',
      fields: [
        { kind: 'text', name: 'name', label: 'Name', value: '', placeholder: 'feature/login' },
        { kind: 'check', name: 'checkout', label: 'Check out the new branch', value: true },
      ],
      check: ({ name, checkout }) => {
        const error = refNameError(name as string);
        return error === undefined ? { command: formatCommand(branchArgs(name as string, short(hash), !!checkout)) } : { error };
      },
    });
    if (!values) return;
    const name = values.name as string;
    await this.runner.run(`Creating branch ${name}`, () => this.git.createBranch(name, hash, !!values.checkout));
  }

  async rename(oldName: string): Promise<void> {
    const name = await this.runner.askName(`Rename "${oldName}"`, 'New name', 'Rename', oldName);
    if (name && name !== oldName) {
      await this.runner.run(`Renaming ${oldName}`, () => this.git.renameBranch(oldName, name));
    }
  }

  async delete(name: string): Promise<void> {
    if (!(await confirm(`Delete branch "${name}"?`, 'Only the local branch is deleted.', 'Delete Branch'))) return;
    let unmerged = false;
    await this.runner.run(`Deleting ${name}`, async () => {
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
      await this.runner.run(`Deleting ${name}`, () => this.git.deleteBranch(name, true));
    }
  }

  async mergeBranch(ref: GitRef): Promise<void> {
    await this.merge(await this.git.getShortName(ref), `"${nameOf(ref)}"`);
  }

  /** Merges a branch or a commit. */
  async merge(ref: string, name: string): Promise<void> {
    const optionsOf = (values: Record<string, unknown>): MergeOptions => ({
      mode: values.mode as MergeOptions['mode'],
      noCommit: !!values.noCommit,
      message: (values.message as string).trim(),
    });
    const makesCommit = { name: 'mode', is: ['default', 'no-ff'] };
    const values = await this.runner.host.ask({
      title: `Merge ${name} into ${await this.runner.currentName()}`,
      action: 'Merge',
      fields: [
        {
          kind: 'radio',
          name: 'mode',
          label: 'How',
          value: 'default',
          options: [
            { value: 'default', label: 'Normal', hint: 'Just moves the branch forward when it has no commits of its own' },
            { value: 'no-ff', label: 'Always create a merge commit', hint: 'Keeps visible that this was a branch' },
            { value: 'ff-only', label: 'Only move forward', hint: 'Stops when a merge commit would be needed' },
            { value: 'squash', label: 'Squash', hint: 'Stages all changes as one, for you to commit. The branch does not count as merged' },
          ],
        },
        { kind: 'check', name: 'noCommit', label: 'Do not commit yet', value: false, hint: 'Lets you check or change the result first', when: makesCommit },
        { kind: 'text', name: 'message', label: 'Message', value: '', multiline: true, placeholder: "Git's own message", when: makesCommit },
      ],
      check: (v) => ({ command: formatCommand(mergeArgs(ref, optionsOf(v))) }),
    });
    if (!values) return;
    const options = optionsOf(values);
    if (!(await this.runner.run(`Merging ${name}`, () => this.git.merge(ref, options)))) return;
    // The result is waiting to be committed.
    const isPending = options.mode === 'squash' || (options.noCommit && options.mode !== 'ff-only');
    if (isPending && (await this.git.getStatus()).changes > 0) this.runner.host.open(UNCOMMITTED);
  }

  async rebase(ref: GitRef): Promise<void> {
    const name = nameOf(ref);
    const current = await this.runner.currentName();
    if (await confirm(`Rebase ${current} onto "${name}"?`, 'This rewrites the commits that are not on the target branch.', 'Rebase')) {
      await this.runner.run(`Rebasing onto ${name}`, () => this.git.rebase(ref.fullName));
    }
  }

  /** Offers what makes sense after dragging one branch onto another. */
  async combine(source: GitRef, target: GitRef): Promise<void> {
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
      await this.runner.run(choice.label, () => this.git.rebase(target.fullName, source.name));
      return;
    }
    await this.runner.run(choice.label, async () => {
      if ((await this.git.getCurrentBranch()) !== target.name) await this.git.checkoutBranch(target.name);
      await this.git.merge(await this.git.getShortName(source));
    });
  }
}
