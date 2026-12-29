import * as path from 'path';
import * as vscode from 'vscode';
import type { ChangedFile } from '../shared/messages';
import { confirm, short, type Runner } from './runner';

/** Actions on files from other commits. */
export class FileOperations {
  constructor(private readonly runner: Runner) {}

  private get git() {
    return this.runner.git;
  }

  async saveAs(hash: string, filePath: string): Promise<void> {
    const { name, ext } = path.parse(filePath);
    const target = await vscode.window.showSaveDialog({
      defaultUri: vscode.Uri.file(path.join(this.git.root, `${name}-${short(hash)}${ext}`)),
      title: `Save ${name}${ext} from ${short(hash)}`,
    });
    if (target) await vscode.workspace.fs.writeFile(target, await this.git.getFileBytes(hash, filePath));
  }

  /** Brings a file back to how it was before (`from`) or after (`to`) a change. */
  async restore(from: string | undefined, to: string, file: ChangedFile, side: 'before' | 'after'): Promise<void> {
    const { status, oldPath } = file;
    const isBefore = side === 'before';
    const source = isBefore ? from : (file.revision ?? to);
    // A renamed file goes back to its old place.
    const isRename = status === 'R' && !!oldPath;
    const isGone = isBefore ? status === 'A' || status === 'C' || status === 'U' : status === 'D';
    const restored = isGone || !source ? undefined : isBefore && isRename ? oldPath : file.path;
    const removed = !restored ? file.path : isRename ? (isBefore ? file.path : oldPath) : undefined;

    const touched = [restored, removed].filter((p): p is string => !!p);
    const changed: string[] = [];
    for (const name of touched) if (await this.git.hasChanges(name)) changed.push(name);
    if (
      changed.length > 0 &&
      !(await confirm(`Replace "${changed.join('" and "')}"?`, 'Its uncommitted changes will be permanently lost.', 'Replace'))
    ) {
      return;
    }
    await this.runner.runQuick(async () => {
      // First what can fail, so that nothing is deleted for nothing.
      if (restored) await this.git.restoreFile(source!, restored);
      if (removed) await this.git.removeFile(removed);
      const result = restored ? `Restored ${restored} from ${short(source!)}` : `Removed ${file.path}`;
      vscode.window.setStatusBarMessage(`$(check) ${result}`, 5000);
    });
  }

  /** Shows a commit given by its hash, a branch, a tag, or an expression such as `HEAD~3`. */
  async goTo(text?: string): Promise<void> {
    const values = text
      ? { text }
      : await this.runner.host.ask({
          title: 'Go to Commit',
          action: 'Go',
          fields: [{ kind: 'text', name: 'text', label: 'Hash, branch or tag', value: '', placeholder: 'a1b2c3d, v1.0 or HEAD~3' }],
          check: (v) => ({ error: (v.text as string).trim() ? undefined : '' }),
        });
    if (!values) return;
    const name = (values.text as string).trim();
    const hash = await this.git.resolveCommit(name);
    if (!hash) void vscode.window.showWarningMessage(`BranchScope: There is no commit "${name}" in this repository.`);
    else this.runner.host.open(hash, (await this.git.findLost([hash])).has(hash));
  }
}
