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
    this.watchWorkingTree();
    void this.watchGitDirs();
  }

  /** Changes made by other programs, such as a command in the terminal, which none of the events above report. */
  private watchWorkingTree(): void {
    const watcher = vscode.workspace.createFileSystemWatcher(new vscode.RelativePattern(vscode.Uri.file(this.git.root), '**'));
    const handle = (uri: vscode.Uri) => {
      // Git's own folder is watched separately, and installed packages are ignored by Git.
      if (!/(^|\/)(\.git|node_modules)(\/|$)/.test(path.relative(this.git.root, uri.fsPath).replace(/\\/g, '/'))) this.schedule();
    };
    this.disposables.push(watcher, watcher.onDidChange(handle), watcher.onDidCreate(handle), watcher.onDidDelete(handle));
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
