import * as path from 'path';
import * as vscode from 'vscode';
import type { GitClient } from './git/gitClient';

const DEBOUNCE_MS = 400;

/** Calls `onChange` shortly after the repository or its working tree changes. */
export class RepoWatcher implements vscode.Disposable {
  private readonly disposables: vscode.Disposable[] = [];
  private timer: ReturnType<typeof setTimeout> | undefined;
  private disposed = false;

  constructor(
    private readonly git: GitClient,
    private readonly onChange: () => void
  ) {
    this.disposables.push(
      vscode.workspace.onDidSaveTextDocument((doc) => {
        if (doc.uri.scheme === 'file') this.schedule();
      }),
      vscode.workspace.onDidCreateFiles(() => this.schedule()),
      vscode.workspace.onDidDeleteFiles(() => this.schedule()),
      vscode.workspace.onDidRenameFiles(() => this.schedule()),
      // Catches edits made by other programs.
      vscode.window.onDidChangeWindowState((state) => {
        if (state.focused) this.schedule();
      })
    );
    void this.watchGitDirs();
  }

  private async watchGitDirs(): Promise<void> {
    let dirs: Set<string>;
    try {
      dirs = new Set([await this.git.getGitDir(), await this.git.getCommonDir()]);
    } catch {
      return;
    }
    if (this.disposed) return;
    for (const dir of dirs) {
      const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(dir), '**'));
      const handle = (uri: vscode.Uri) => {
        const relative = path.relative(dir, uri.fsPath).replace(/\\/g, '/');
        if (!relative.startsWith('objects/') && !relative.endsWith('.lock')) this.schedule();
      };
      this.disposables.push(
        watcher,
        watcher.onDidChange(handle),
        watcher.onDidCreate(handle),
        watcher.onDidDelete(handle)
      );
    }
  }

  private schedule(): void {
    if (this.disposed) return;
    clearTimeout(this.timer);
    this.timer = setTimeout(this.onChange, DEBOUNCE_MS);
  }

  dispose(): void {
    this.disposed = true;
    clearTimeout(this.timer);
    this.disposables.forEach((d) => d.dispose());
  }
}
