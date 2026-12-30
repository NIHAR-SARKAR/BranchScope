import { randomBytes } from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import { openWorkingTreeDiff, openWorkingFile } from '../diffProvider';
import { GitClient } from '../git/gitClient';
import { RepoWatcher } from '../repoWatcher';
import { samePath } from '../repositories';
import { defaultOpenSections, sectionIds, type Dashboard, type DashboardToExt, type ExtToDashboard, type OpenSections } from '../shared/dashboard';
import { UNCOMMITTED, type DateFormat, type GitStash } from '../shared/messages';
import { readDashboard } from './dashboardData';

export const VIEW_ID = 'branchscope.launcher';
const OPEN_SECTIONS_KEY = 'dashboardSections';

/**
 * Shows in the side bar how the checked-out branch stands: what there is to commit, pull and push,
 * the newest commits, branches and stashes. It stays in view while files are edited, unlike the graph.
 */
export class DashboardViewProvider implements vscode.WebviewViewProvider, vscode.Disposable {
  private view: vscode.WebviewView | undefined;
  private readonly disposables: vscode.Disposable[] = [];
  private git: GitClient | undefined;
  private watcher: RepoWatcher | undefined;
  private shown: Dashboard | undefined;
  /** Something changed while the view was out of sight. */
  private isStale = false;
  /** Counts reads, so that a slow one never replaces a newer one. */
  private reads = 0;

  constructor(
    private readonly extensionUri: vscode.Uri,
    private readonly state: vscode.Memento,
    /** Finds the repository to start with. */
    private readonly findRoot: () => Promise<string | undefined>,
    private readonly applyStash: (stash: GitStash) => Promise<void>
  ) {
    this.disposables.push(
      vscode.window.registerWebviewViewProvider(VIEW_ID, this),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('branchscope.autoRefresh')) this.watch();
        if (e.affectsConfiguration('branchscope')) this.refresh();
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => {
        this.git = undefined;
        this.refresh();
      })
    );
  }

  get root(): string | undefined {
    return this.git?.root;
  }

  show(root: string): void {
    if (this.git && samePath(this.git.root, root)) return;
    this.setRoot(root);
    this.refresh();
  }

  refresh(): void {
    this.isStale = !this.view?.visible;
    if (this.view?.visible) void this.send();
  }

  resolveWebviewView(view: vscode.WebviewView): void {
    this.view = view;
    const out = vscode.Uri.joinPath(this.extensionUri, 'out');
    view.webview.options = { enableScripts: true, localResourceRoots: [out] };
    if (this.git) view.description = path.basename(this.git.root);
    view.webview.onDidReceiveMessage((message: DashboardToExt) => void this.receive(message).catch((err) => vscode.window.showErrorMessage(`BranchScope: ${(err as Error).message}`)));
    view.onDidChangeVisibility(() => view.visible && this.isStale && this.refresh());
    view.onDidDispose(() => (this.view = undefined));
    view.webview.html = getHtml(view.webview, vscode.Uri.joinPath(out, 'sidebar.js'));
  }

  private setRoot(root: string): void {
    this.git = new GitClient(root);
    this.shown = undefined;
    if (this.view) this.view.description = path.basename(root);
    this.watch();
  }

  private watch(): void {
    this.watcher?.dispose();
    const isEnabled = vscode.workspace.getConfiguration('branchscope').get('autoRefresh', true);
    this.watcher = this.git && isEnabled ? new RepoWatcher(this.git, () => this.refresh()) : undefined;
  }

  private post(message: ExtToDashboard): void {
    void this.view?.webview.postMessage(message);
  }

  private get openSections(): OpenSections {
    return { ...defaultOpenSections, ...this.state.get<Partial<OpenSections>>(OPEN_SECTIONS_KEY) };
  }

  private async send(): Promise<void> {
    const read = ++this.reads;
    this.isStale = false;
    try {
      if (!this.git) {
        const root = await this.findRoot();
        // The graph may have chosen one in the meantime.
        if (root && !this.git) this.setRoot(root);
      }
      const { git } = this;
      const config = vscode.workspace.getConfiguration('branchscope');
      const dashboard = git
        ? await readDashboard(git, { dateFormat: config.get<DateFormat>('dateFormat', 'relative'), dateType: config.get<'author' | 'commit'>('dateType', 'author') })
        : undefined;
      if (read !== this.reads || git !== this.git) return;
      this.shown = dashboard;
      this.post({ type: 'data', payload: { dashboard: dashboard ?? null, open: this.openSections } });
    } catch (err) {
      // The repository can be briefly unreadable while git is writing, so what was shown stays.
      if (read === this.reads && !this.shown) this.post({ type: 'failed', payload: { message: (err as Error).message } });
    }
  }

  private async receive(message: DashboardToExt): Promise<void> {
    const root = this.git?.root;
    const run = (command: string, ...args: unknown[]) => vscode.commands.executeCommand(command, ...args);
    switch (message.type) {
      case 'ready':
        return this.send();
      case 'toggle': {
        const { section, open } = message.payload;
        if (!sectionIds.includes(section)) return;
        const sections = { ...this.openSections, [section]: open };
        await this.state.update(OPEN_SECTIONS_KEY, sections);
        if (this.shown) this.post({ type: 'data', payload: { dashboard: this.shown, open: sections } });
        return;
      }
      case 'openGraph':
        await run('branchscope.openCommit', root);
        return;
      case 'commit':
        await run('branchscope.openCommit', root, UNCOMMITTED);
        return;
      case 'openCommit':
        await run('branchscope.openCommit', root, message.payload.hash);
        return;
      case 'stash':
      case 'fetch':
      case 'pull':
      case 'push':
        await run(`branchscope.${message.type}`);
        return;
      case 'applyStash': {
        const stash = (await this.git?.getStashes())?.find((s) => s.hash === message.payload.hash);
        if (stash) await this.applyStash(stash);
        return;
      }
      case 'openFile': {
        const { path: filePath, staged } = message.payload;
        const listed = this.shown?.files.find((f) => f.path === filePath && f.staged === staged);
        if (!root || !listed) return;
        // A conflicted file is resolved in the file itself.
        if (listed.status === '!') return openWorkingFile(root, filePath);
        const tree = await this.git!.getWorkingTree();
        const file = (staged ? tree.staged : tree.unstaged).find((f) => f.path === filePath);
        if (file) await openWorkingTreeDiff(root, file, staged);
        return;
      }
    }
  }

  dispose(): void {
    this.watcher?.dispose();
    this.disposables.forEach((d) => d.dispose());
  }
}

function getHtml(webview: vscode.Webview, script: vscode.Uri): string {
  const nonce = randomBytes(16).toString('hex');
  return `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="UTF-8">
  <meta name="viewport" content="width=device-width, initial-scale=1.0">
  <meta http-equiv="Content-Security-Policy" content="default-src 'none'; script-src 'nonce-${nonce}'; style-src 'unsafe-inline';">
  <title>BranchScope</title>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${webview.asWebviewUri(script)}"></script>
</body>
</html>`;
}
