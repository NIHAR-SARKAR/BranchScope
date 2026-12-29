import type { Dialog } from './operations/runner';
import type { DialogValues, ExtToWebMessage, WebToExtMessage } from './shared/messages';

/** Shows one dialog at a time in the graph. What the values mean is decided here, not in the graph. */
export class Dialogs {
  private current: { id: number; dialog: Dialog; resolve: (values: DialogValues | undefined) => void } | undefined;
  private lastId = 0;

  constructor(private readonly post: (message: ExtToWebMessage) => void) {}

  ask(dialog: Dialog): Promise<DialogValues | undefined> {
    this.close();
    return new Promise((resolve) => {
      this.current = { id: ++this.lastId, dialog, resolve };
      this.show();
    });
  }

  /** Shows the open dialog, also when the graph has only just become ready. */
  show(): void {
    if (!this.current) return;
    const { id, dialog } = this.current;
    const { check, ...spec } = dialog;
    const values = Object.fromEntries(spec.fields.map((f) => [f.name, f.value]));
    this.post({ type: 'dialog', payload: { id, spec, state: check(values) } });
  }

  /** Cancels the open dialog, or answers it. */
  close(values?: DialogValues): void {
    if (!this.current) return;
    const { id, resolve } = this.current;
    this.current = undefined;
    this.post({ type: 'dialogClosed', payload: { id } });
    resolve(values);
  }

  /** Returns false when the message has nothing to do with dialogs. */
  handle(message: WebToExtMessage): boolean {
    if (message.type !== 'dialogChanged' && message.type !== 'dialogConfirmed' && message.type !== 'dialogCancelled') return false;
    if (message.payload.id !== this.current?.id) return true;
    if (message.type === 'dialogCancelled') {
      this.close();
      return true;
    }
    const { id, values } = message.payload;
    const state = this.current.dialog.check(values);
    if (message.type === 'dialogConfirmed' && state.error === undefined) this.close(values);
    else this.post({ type: 'dialogState', payload: { id, state } });
    return true;
  }
}
