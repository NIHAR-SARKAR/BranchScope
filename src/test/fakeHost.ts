import type { Dialog, Host } from '../operations/runner';
import type { DialogState, DialogValues } from '../shared/messages';

/** Stands in for the graph. Answers dialogs with their defaults plus the given values, and cancels when there are none. */
export class FakeHost implements Host {
  refreshes = 0;
  fileChanges = 0;
  readonly committed: string[] = [];
  readonly opened: string[] = [];
  readonly dialogs: Dialog[] = [];
  /** What each dialog showed when it was answered. */
  readonly states: DialogState[] = [];
  private answers: DialogValues[] = [];

  answer(...answers: DialogValues[]): void {
    this.answers = answers;
  }

  onFinished = () => void this.refreshes++;
  onFilesChanged = () => void this.fileChanges++;
  onCommitted = (message: string) => void this.committed.push(message);
  open = (hash: string) => void this.opened.push(hash);

  ask = async (dialog: Dialog): Promise<DialogValues | undefined> => {
    this.dialogs.push(dialog);
    const answer = this.answers.shift();
    const values = { ...Object.fromEntries(dialog.fields.map((f) => [f.name, f.value])), ...answer };
    const state = dialog.check(values);
    this.states.push(state);
    return answer && state.error === undefined ? values : undefined;
  };
}
