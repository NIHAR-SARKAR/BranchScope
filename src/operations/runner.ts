import * as vscode from 'vscode';
import type { GitClient } from '../git/gitClient';
import { GitError } from '../git/run';
import { operationNames, UNCOMMITTED, type DialogSpec, type DialogState, type DialogValues, type GitRef, type RebasePlan } from '../shared/messages';
import type { UndoHistory, UndoMode } from '../undo';

/** A form together with the rules that turn its values into a command, an error or a warning. */
export interface Dialog extends DialogSpec {
  check(values: DialogValues): DialogState;
}

/** What Git actions need from the graph they were started in. */
export interface Host {
  /** The history may have changed. */
  onFinished(): void;
  /** Only uncommitted changes were touched, so the history can stay as it is. */
  onFilesChanged(): void;
  onCommitted(message: string): void;
  /** Resolves to undefined when the dialog is cancelled. */
  ask(dialog: Dialog): Promise<DialogValues | undefined>;
  /** Selects a commit, or the uncommitted changes. The graph does not contain lost commits. */
  open(hash: string, isLost?: boolean): void;
  /** Shows the editor for an interactive rebase. */
  openRebase(plan: RebasePlan): void;
  /** The editor is no longer needed. */
  onRebaseStarted(): void;
}

export const short = (hash: string) => hash.slice(0, 7);

export const nameOf = (ref: Pick<GitRef, 'name' | 'remote'>) => (ref.remote ? `${ref.remote}/${ref.name}` : ref.name);

export async function confirm(message: string, detail: string, action: string): Promise<boolean> {
  return (await vscode.window.showWarningMessage(message, { modal: true, detail }, action)) === action;
}

/** Follows git's rules closely enough to give feedback while typing; git has the last word. */
export function refNameError(value: string): string | undefined {
  // Nothing to complain about while the field is still empty.
  if (!value.trim()) return '';
  if (
    /[\s~^:?*[\\\x00-\x1f\x7f]|\.\.|@\{|\/\/|\/\.|\.lock(\/|$)/.test(value) ||
    /^[-./]|[./]$|^@$/.test(value)
  ) {
    return `"${value}" is not a valid Git name.`;
  }
  return undefined;
}

type Action = (signal: AbortSignal) => Promise<void>;

/** Runs Git actions for the graph, and reports their failures. */
export class Runner {
  private running = false;
  /** The last of the quick actions, which wait for each other. */
  private quickActions: Promise<void> = Promise.resolve();

  constructor(
    readonly git: GitClient,
    readonly host: Host,
    readonly undo: UndoHistory
  ) {}

  /** Asks for a single branch, tag or remote name. */
  async askName(title: string, label: string, action: string, value = ''): Promise<string | undefined> {
    const values = await this.host.ask({
      title,
      action,
      fields: [{ kind: 'text', name: 'name', label, value }],
      check: ({ name }) => ({ error: refNameError(name as string) }),
    });
    return values?.name as string | undefined;
  }

  async currentName(): Promise<string> {
    const branch = await this.git.getCurrentBranch();
    return branch ? `"${branch}"` : 'the detached HEAD';
  }

  /** Runs one Git action at a time and always refreshes afterwards. Returns whether it succeeded. */
  async run(title: string, action: Action, cancellable = false): Promise<boolean> {
    if (this.running) {
      void vscode.window.showWarningMessage('BranchScope: Another Git action is still running.');
      return false;
    }
    this.running = true;
    const controller = new AbortController();
    try {
      await this.quickActions;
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
      this.host.onFinished();
    }
  }

  /** Runs an action that changes the history of a branch, and makes it possible to undo it. */
  runRewrite(title: string, mode: UndoMode, action: (undo: UndoHistory) => Promise<void>): Promise<boolean> {
    return this.run(title, () =>
      this.watchRewrite(async () => {
        await this.undo.begin(title, mode);
        await action(this.undo);
      })
    );
  }

  /** Runs an action that starts, or goes on with, rewriting history, and tidies up if that is finished afterwards. */
  async watchRewrite(action: () => Promise<void>): Promise<void> {
    const stashes = (await this.git.getStashes()).length;
    try {
      await this.undo.track(action);
    } finally {
      await this.git.cleanUpRebase();
      // Git keeps changes it had set aside in a stash when it cannot restore them.
      if (!(await this.git.getOperation()) && (await this.git.getStashes()).length > stashes) {
        void vscode.window.showWarningMessage(
          'BranchScope: Your uncommitted changes conflict with the new history. They are safe in the newest stash.'
        );
      }
    }
  }

  /** Resolves once all short actions requested so far, and while waiting, have ended. */
  async whenQuickActionsEnd(): Promise<void> {
    let last;
    while (last !== this.quickActions) {
      last = this.quickActions;
      await last;
    }
  }

  /** Runs a short action on uncommitted files, such as staging. These queue up instead of being refused. */
  runQuick(action: () => Promise<void>): Promise<void> {
    this.quickActions = this.quickActions
      .then(action)
      .catch((err: Error) => void vscode.window.showErrorMessage(`BranchScope: ${err.message}`))
      .then(() => this.host.onFilesChanged());
    return this.quickActions;
  }

  private async reportFailure(err: Error): Promise<void> {
    const { operation, conflicts } = await this.git.getStatus().catch(() => ({ operation: undefined, conflicts: 0 }));
    const isConflict = conflicts > 0 && err instanceof GitError && /conflict|could not apply/i.test(err.output);
    if (operation && conflicts === 0 && err instanceof GitError && /is now empty/.test(err.output)) {
      void vscode.window.showWarningMessage(`BranchScope: The ${operationNames[operation]} stopped because the changes of a commit are already here. Choose Skip to leave it out.`);
      return;
    }
    if (!isConflict) {
      void vscode.window.showErrorMessage(`BranchScope: ${err.message}`);
      return;
    }
    const files = `${conflicts} conflicted file${conflicts === 1 ? '' : 's'}`;
    void vscode.window.showWarningMessage(
      operation
        ? `BranchScope: The ${operationNames[operation]} stopped with ${files}. Resolve them in the graph, then choose ${operation === 'merge' ? 'Commit' : 'Continue'}.`
        : `BranchScope: The changes were applied with ${files}. Resolve them in the graph.`
    );
    this.host.open(UNCOMMITTED);
  }
}
