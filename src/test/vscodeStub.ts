import * as fs from 'fs';

/** Stands in for the parts of VS Code that `Operations` uses, with scripted answers to prompts. */
type Answer = string | undefined;

export const answers: Answer[] = [];
export const shown: string[] = [];

export function resetPrompts(...next: Answer[]): void {
  answers.splice(0, answers.length, ...next);
  shown.length = 0;
}

function answer(prompt: string): Answer {
  shown.push(prompt);
  return answers.shift();
}

export const ProgressLocation = { Notification: 15, Window: 10 };

export const Uri = { file: (fsPath: string) => ({ fsPath }) };

/** When false, deleting to the recycle bin fails, as on systems without one. */
export const trash = { available: true, received: [] as string[] };

export const workspace = {
  getConfiguration: () => ({ get: (_name: string, fallback: unknown) => fallback }),
  fs: {
    writeFile: async ({ fsPath }: { fsPath: string }, content: Uint8Array) => fs.writeFileSync(fsPath, content),
    delete: async ({ fsPath }: { fsPath: string }, { useTrash }: { useTrash: boolean }) => {
      if (useTrash && !trash.available) throw new Error('No recycle bin.');
      if (useTrash) trash.received.push(fsPath);
      fs.rmSync(fsPath, { recursive: true });
    },
  },
};

export const window = {
  showInputBox: async (options: { prompt: string }) => answer(options.prompt),
  showQuickPick: async (items: (string | { label: string })[], options: { placeHolder: string }) => {
    const label = answer(options.placeHolder);
    return items.find((item) => (typeof item === 'string' ? item : item.label) === label);
  },
  showWarningMessage: async (message: string, options?: { modal?: boolean }) =>
    options?.modal ? answer(message) : void shown.push(message),
  /** Answered with paths, several separated by line breaks. */
  showSaveDialog: async (options: { title: string }) => {
    const fsPath = answer(options.title);
    return fsPath && { fsPath };
  },
  showOpenDialog: async (options: { title: string }) => answer(options.title)?.split('\n').map((fsPath) => ({ fsPath })),
  setStatusBarMessage: (message: string) => void shown.push(message),
  showErrorMessage: async (message: string) => void shown.push(message),
  showInformationMessage: async (message: string) => void shown.push(message),
  withProgress: (_options: unknown, task: (progress: unknown, token: unknown) => Promise<void>) =>
    task({}, { onCancellationRequested: () => undefined }),
};
