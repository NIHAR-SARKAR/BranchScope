import * as vscode from 'vscode';
import { cherryPickArgs, formatCommand, rebaseArgs, revertArgs, type PickOptions, type PlainRebaseOptions } from '../git/commands';
import type { RebaseOptions } from '../git/gitHistory';
import type { DialogField, DialogValues, GitRef, RebasePlan, RebaseStep } from '../shared/messages';
import { UNCOMMITTED } from '../shared/messages';
import { joinMessages, stepsError } from '../shared/rebase';
import { confirm, nameOf, short, type Runner } from './runner';

const countOf = (count: number) => `${count} commit${count === 1 ? '' : 's'}`;

function pushedWarning({ pushed }: Pick<RebasePlan, 'pushed'>): string | undefined {
  if (pushed === 0) return undefined;
  return `${countOf(pushed)} to be rewritten ${pushed === 1 ? 'is' : 'are'} already pushed. You will have to force push, and others who have ${pushed === 1 ? 'it' : 'them'} will have to repair their branches.`;
}

const pickAll = (plan: RebasePlan): RebaseStep[] => plan.commits.map(({ hash }) => ({ hash, action: 'pick' }));

/** Lists branches that would otherwise keep the old commits. */
function moveBranchesField(plan: RebasePlan | undefined): DialogField[] {
  if (!plan?.canMoveBranches) return [];
  const names = plan.commits.flatMap((c) => c.branches);
  return [{ kind: 'check', name: 'moveBranches', label: 'Move other branches along', value: false, hint: names.join(', ') }];
}

/** Actions that apply, change or remove existing commits. */
export class HistoryOperations {
  constructor(private readonly runner: Runner) {}

  private get git() {
    return this.runner.git;
  }

  private rewrite(title: string, plan: RebasePlan, steps: RebaseStep[], options: Partial<RebaseOptions> = {}): Promise<boolean> {
    return this.runner.runRewrite(title, 'keep', () =>
      this.git.rebaseSteps(plan, steps, { autostash: plan.changes > 0, moveBranches: false, ...options })
    );
  }

  /** Asks for a commit message, together with the options of the rebase behind it. */
  private async askMessage(title: string, action: string, message: string, plan?: RebasePlan): Promise<{ message: string; moveBranches: boolean } | undefined> {
    const values = await this.runner.host.ask({
      title,
      action,
      fields: [{ kind: 'text', name: 'message', label: 'Message', value: message, multiline: true }, ...moveBranchesField(plan)],
      check: (v) => ({ error: (v.message as string).trim() ? undefined : '', warning: plan && pushedWarning(plan) }),
    });
    return values && { message: (values.message as string).trim(), moveBranches: !!values.moveBranches };
  }

  async reword(hash: string): Promise<void> {
    const title = `Reword ${short(hash)}`;
    if (hash === (await this.git.getHead())) {
      // Needs no rebase, so it also works for merges and leaves staged changes alone.
      const { headMessage, headPushedTo } = await this.git.getWorkingTree();
      const answer = await this.askMessage(title, 'Reword', headMessage);
      if (!answer || answer.message === headMessage) return;
      if (headPushedTo && !(await this.confirmPushed(1))) return;
      await this.runner.runRewrite(title, 'soft', () => this.git.rewordHead(answer.message));
      return;
    }
    const plan = await this.git.getRebasePlan({ commit: hash });
    const { message } = plan.commits[0];
    const answer = await this.askMessage(title, 'Reword', message, plan);
    if (!answer || answer.message === message) return;
    const steps = pickAll(plan);
    steps[0] = { hash, action: 'reword', message: answer.message };
    await this.rewrite(title, plan, steps, answer);
  }

  private confirmPushed(pushed: number): Promise<boolean> {
    return confirm('Rewrite commits that are already pushed?', pushedWarning({ pushed })!, 'Rewrite Anyway');
  }

  /** Joins neighbouring commits, given newest first. */
  async combine(hashes: string[]): Promise<void> {
    const plan = await this.git.getRebasePlan({ commit: hashes[hashes.length - 1] });
    const chosen = new Set(hashes);
    const isTogether = plan.commits.slice(0, hashes.length).every((c) => chosen.has(c.hash));
    if (!isTogether) {
      void vscode.window.showWarningMessage(
        'BranchScope: Only commits that follow each other on the current branch can be combined. Use Interactive Rebase to move them together first.'
      );
      return;
    }
    const steps = plan.commits.map(({ hash }, i): RebaseStep => ({ hash, action: i > 0 && chosen.has(hash) ? 'squash' : 'pick' }));
    const group = { leader: steps[0], followers: steps.slice(1, hashes.length) };
    const message = joinMessages(group, new Map(plan.commits.map((c) => [c.hash, c])));
    const title = `Combine ${countOf(hashes.length)}`;
    const answer = await this.askMessage(title, 'Combine', message, plan);
    if (!answer) return;
    steps[0].message = answer.message;
    await this.rewrite(title, plan, steps, answer);
  }

  /** Adds what is staged to an older commit. */
  async fixup(hash: string): Promise<void> {
    const status = await this.git.getStatus();
    if (status.staged === 0) {
      void vscode.window.showWarningMessage('BranchScope: Stage the changes you want to add first.');
      return;
    }
    const title = `Add changes to ${short(hash)}`;
    if (hash === status.head) {
      const { headPushedTo } = await this.git.getWorkingTree();
      if (headPushedTo && !(await this.confirmPushed(1))) return;
      await this.runner.runRewrite(title, 'soft', () => this.git.amendStaged());
      return;
    }
    // Refuses early, before anything is committed.
    const { pushed } = await this.git.getRebasePlan({ commit: hash });
    if (pushed > 0 && !(await this.confirmPushed(pushed))) return;
    await this.runner.runRewrite(title, 'soft', async (undo) => {
      const fixup = await this.git.commitFixup(hash);
      await undo.setTemporaryCommit(fixup);
      const plan = await this.git.getRebasePlan({ commit: hash });
      const [target, ...others] = pickAll(plan);
      const steps: RebaseStep[] = [target, { hash: fixup, action: 'fixup' }, ...others.filter((s) => s.hash !== fixup)];
      await this.git.rebaseSteps(plan, steps, { autostash: plan.changes > 0, moveBranches: false });
    });
  }

  async drop(hash: string): Promise<void> {
    const plan = await this.git.getRebasePlan({ commit: hash });
    const detail = [`Its changes are removed from ${await this.runner.currentName()}.`, plan.commits.length > 1 && 'All later commits are rewritten.', pushedWarning(plan)];
    if (!(await confirm(`Drop commit ${short(hash)}?`, detail.filter(Boolean).join(' '), 'Drop Commit'))) return;
    const steps = pickAll(plan);
    steps[0].action = 'drop';
    await this.rewrite(`Drop ${short(hash)}`, plan, steps);
  }

  // ---- Rebase ----

  /** Opens the editor for the commits from this one up to the current branch. */
  async plan(hash: string): Promise<void> {
    this.runner.host.openRebase(await this.git.getRebasePlan({ commit: hash }));
  }

  async start(plan: RebasePlan, steps: RebaseStep[], options: RebaseOptions): Promise<void> {
    const error = stepsError(steps, !!plan.base) ?? ((await this.git.getHead()) === plan.head ? undefined : 'The branch has changed in the meantime. Start again with its current commits.');
    if (error) {
      void vscode.window.showWarningMessage(`BranchScope: ${error}`);
      return;
    }
    this.runner.host.onRebaseStarted();
    await this.rewrite(`Rebase ${countOf(steps.length)}`, plan, steps, options);
  }

  async rebaseOnto(ref: GitRef): Promise<void> {
    const name = nameOf(ref);
    const target = await this.git.getShortName(ref);
    const [status, hasMerges] = await Promise.all([this.git.getStatus(), this.git.hasMergesSince(ref.fullName)]);
    // There is nothing to edit when the branch has no commits of its own, but it can still move forward.
    const plan = hasMerges ? undefined : await this.git.getRebasePlan({ onto: ref.fullName, name }).catch(() => undefined);
    const optionsOf = (v: DialogValues): PlainRebaseOptions => ({ autostash: !!v.autostash, moveBranches: !!v.moveBranches });
    const values = await this.runner.host.ask({
      title: `Rebase ${await this.runner.currentName()} onto "${name}"`,
      action: 'Rebase',
      fields: [
        ...(plan ? [{ kind: 'check' as const, name: 'interactive', label: `Choose what happens to each of the ${countOf(plan.commits.length)}`, value: false }] : []),
        ...(status.changes > 0
          ? [{ kind: 'check' as const, name: 'autostash', label: 'Set uncommitted changes aside and restore them afterwards', value: true }]
          : []),
        ...moveBranchesField(plan),
      ],
      check: (v) => ({
        command: v.interactive ? formatCommand(['rebase', '--interactive', target]) : formatCommand(rebaseArgs(target, optionsOf(v))),
        warning: [hasMerges && 'Merge commits are not kept: the commits they joined are put in a row.', plan && pushedWarning(plan)].filter(Boolean).join(' ') || undefined,
      }),
    });
    if (!values) return;
    if (values.interactive && plan) this.runner.host.openRebase(plan);
    else await this.runner.runRewrite(`Rebase onto ${name}`, 'keep', () => this.git.rebase(target, optionsOf(values)));
  }

  // ---- Cherry-pick and revert ----

  /** Takes commits newest first, as the graph shows them. */
  async pickOrRevert(kind: 'cherry-pick' | 'revert', hashes: string[]): Promise<void> {
    const isPick = kind === 'cherry-pick';
    // Reverting goes backwards through the history, applying goes forwards.
    const commits = await this.git.getSubjects(isPick ? [...hashes].reverse() : hashes);
    const merge = commits.find((c) => c.parents.length > 1);
    if (merge && commits.length > 1) {
      void vscode.window.showWarningMessage(`BranchScope: ${short(merge.hash)} is a merge. ${isPick ? 'Cherry-pick' : 'Revert'} merges one at a time.`);
      return;
    }
    const optionsOf = (v: DialogValues): PickOptions => ({
      mainline: v.mainline ? Number(v.mainline) : undefined,
      noCommit: !!v.noCommit,
      recordOrigin: !!v.recordOrigin,
    });
    const argsOf = isPick ? cherryPickArgs : revertArgs;
    const verb = isPick ? 'Cherry-Pick' : 'Revert';
    const values = await this.runner.host.ask({
      title: `${verb} ${commits.length === 1 ? short(commits[0].hash) : countOf(commits.length)} ${isPick ? 'onto' : 'on'} ${await this.runner.currentName()}`,
      action: verb,
      fields: [
        ...(merge
          ? [
              {
                kind: 'radio' as const,
                name: 'mainline',
                label: 'This is a merge commit. Compare its changes with',
                value: '1',
                options: merge.parents.map((parent, i) => ({
                  value: String(i + 1),
                  label: `Parent ${i + 1}: ${short(parent)}`,
                  hint: i === 0 ? 'The branch that was merged into' : undefined,
                })),
              },
            ]
          : []),
        { kind: 'check', name: 'noCommit', label: 'Do not commit yet', value: false, hint: 'Leaves the result staged' },
        ...(isPick ? [{ kind: 'check' as const, name: 'recordOrigin', label: 'Mention the original commit in the message', value: false }] : []),
      ],
      check: (v) => ({
        list: commits.map((c) => `${short(c.hash)} ${c.subject}`),
        command: formatCommand(argsOf(commits.map((c) => short(c.hash)), optionsOf(v))),
      }),
    });
    if (!values) return;
    const ordered = commits.map((c) => c.hash);
    const options = optionsOf(values);
    const isDone = await this.runner.run(isPick ? 'Cherry-picking' : 'Reverting', () => (isPick ? this.git.cherryPick(ordered, options) : this.git.revert(ordered, options)));
    if (isDone && options.noCommit) this.runner.host.open(UNCOMMITTED);
  }

  // ---- Undo ----

  async undo(): Promise<void> {
    const { undo } = this.runner;
    const last = await undo.getLast();
    if (!last) {
      void vscode.window.showInformationMessage('BranchScope: There is nothing to undo where the branch is now.');
      return;
    }
    const detail = [
      `${await this.runner.currentName()} goes back from ${short(last.after)} to ${short(last.before)}.`,
      last.others.length > 0 && `So do ${last.others.map((o) => o.name.replace('refs/heads/', '')).join(', ')}.`,
      'Your uncommitted changes are kept.',
    ];
    if (!(await confirm(`Undo "${last.title}"?`, detail.filter(Boolean).join(' '), 'Undo'))) return;
    await this.runner.run('Undoing', async () => {
      const failed = await undo.undo(last);
      if (failed.length > 0) {
        void vscode.window.showWarningMessage(`BranchScope: These branches have changed since and were left alone: ${failed.join(', ')}.`);
      }
    });
  }
}
