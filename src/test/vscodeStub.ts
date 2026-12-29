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

export const window = {
  showInputBox: async (options: { prompt: string }) => answer(options.prompt),
  showQuickPick: async (items: (string | { label: string })[], options: { placeHolder: string }) => {
    const label = answer(options.placeHolder);
    return items.find((item) => (typeof item === 'string' ? item : item.label) === label);
  },
  showWarningMessage: async (message: string, options?: { modal?: boolean }) =>
    options?.modal ? answer(message) : void shown.push(message),
  showErrorMessage: async (message: string) => void shown.push(message),
  showInformationMessage: async (message: string) => void shown.push(message),
  withProgress: (_options: unknown, task: (progress: unknown, token: unknown) => Promise<void>) =>
    task({}, { onCancellationRequested: () => undefined }),
};
