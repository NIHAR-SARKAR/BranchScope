import { randomBytes } from 'crypto';
import * as path from 'path';
import * as vscode from 'vscode';
import { Dialogs } from './dialogs';
import {
  compareWithWorkingFile,
  openFileAtRevision,
  openFileDiff,
  openMergeEditor,
  openPatch,
  openWorkingFile,
  openWorkingTreeDiff,
} from './diffProvider';
import { GitClient } from './git/gitClient';
import { Operations, openCommitOnRemote } from './operations';
import { RepoWatcher } from './repoWatcher';
import { discoverRepositories, samePath } from './repositories';
import { Reviews } from './reviews';
import { affectsHistory, readGraphSettings, readLogOptions } from './settings';
import type { BlameNotes } from './blame';
import type { Dialog } from './operations/runner';
import type { UndoStorage } from './undo';
import { UNCOMMITTED } from './shared/messages';
import type { DialogValues, ExtToWebMessage, RepoEntry, UiState, WebToExtMessage } from './shared/messages';

interface Session {
  git: GitClient;
  operations: Operations;
  watcher?: RepoWatcher;
  refsSignature?: string;
  /** Stops reading commits that are no longer asked for, such as those of an unfinished search. */
  reading?: AbortController;
  /** Counts reads of the uncommitted changes, so that a slow one never replaces a newer one. */
  workingTreeReads: number;
}

type OpenTarget = Extract<ExtToWebMessage, { type: 'open' }>['payload'];

const UI_STATE_KEY = 'uiState';
const MAX_RECENT_MESSAGES = 20;
const messagesKey = (root: string) => `messages:${root}`;
const undoKey = (root: string) => `undo:${root}`;
const draftKey = (root: string) => `draft:${root}`;

export const undoStorage = ({ workspaceState }: vscode.ExtensionContext, root: string): UndoStorage => ({
  read: () => workspaceState.get(undoKey(root)),
  write: async (state) => workspaceState.update(undoKey(root), state),
});

export const PANEL_TYPE = 'branchscope';

export class GraphPanel implements vscode.Disposable {
  private readonly panel: vscode.WebviewPanel;
  private readonly disposables: vscode.Disposable[] = [];
  private session: Session;
  private ready = false;
  private disposed = false;
  private readonly reviews: Reviews;
  private readonly dialogs = new Dialogs((message) => this.post(message));
  /** Commit or comparison to open once the graph is ready. */
  private toOpen: OpenTarget | undefined;
  /** The same for a list of earlier positions. */
  private pendingReflog: string | undefined;

  constructor(
    private readonly context: vscode.ExtensionContext,
    private repos: RepoEntry[],
    root: string,
    private filePath: string | undefined,
    private readonly blame: BlameNotes,
    private readonly events: {
      onDispose(): void;
      /** Another repository is shown. */
      onRepoChanged(root: string): void;
    },
    /** Panel restored by VS Code after a restart. */
    restored?: vscode.WebviewPanel
  ) {
    this.reviews = new Reviews(context.globalState);
    const out = vscode.Uri.joinPath(context.extensionUri, 'out');
    this.panel =
      restored ??
      vscode.window.createWebviewPanel(PANEL_TYPE, 'BranchScope', vscode.ViewColumn.Active, {
        retainContextWhenHidden: true,
      });
    this.panel.webview.options = { enableScripts: true, localResourceRoots: [out] };
    this.panel.iconPath = vscode.Uri.joinPath(context.extensionUri, 'media', 'branchscope-icon.png');
    this.addRepo(root);
    this.session = this.createSession(root);

    this.disposables.push(
      this.panel.webview.onDidReceiveMessage((message: WebToExtMessage) => this.receive(message)),
      this.panel.onDidDispose(() => {
        this.disposed = true;
        this.dialogs.close();
        this.session.watcher?.dispose();
        this.disposables.forEach((d) => d.dispose());
        events.onDispose();
      }),
      vscode.workspace.onDidChangeConfiguration((e) => {
        if (e.affectsConfiguration('git.alwaysSignOff')) this.post({ type: 'settings', payload: readGraphSettings() });
        if (!e.affectsConfiguration('branchscope')) return;
        this.post({ type: 'settings', payload: readGraphSettings() });
        if (affectsHistory(e)) this.refresh();
        if (e.affectsConfiguration('branchscope.autoRefresh')) this.updateWatcher(this.session);
      }),
      vscode.workspace.onDidChangeWorkspaceFolders(() => void this.updateRepos())
    );
    this.panel.webview.html = getHtml(this.panel.webview, vscode.Uri.joinPath(out, 'webview.js'));
  }

  get root(): string {
    return this.session.git.root;
  }

  get operations(): Operations {
    return this.session.operations;
  }

  reveal(): void {
    this.panel.reveal();
  }

  /** Shows a dialog, which nobody would see while the graph is behind another tab. */
  ask(dialog: Dialog): Promise<DialogValues | undefined> {
    if (!this.panel.visible) this.reveal();
    return this.dialogs.ask(dialog);
  }

  refresh(): void {
    this.post({ type: 'reload' });
  }

  /** Selects a commit, or the comparison of two. */
  open(target: OpenTarget): void {
    this.toOpen = this.ready ? undefined : target;
    this.post({ type: 'open', payload: target });
  }

  toggleRemotes(): void {
    this.post({ type: 'toggleRemotes' });
  }

  /** Shows a repository, optionally limited to the history of one file. */
  show(root: string, filePath?: string): void {
    this.filePath = filePath;
    this.addRepo(root);
    if (!samePath(root, this.session.git.root)) {
      this.dialogs.close();
      this.session.watcher?.dispose();
      this.session = this.createSession(root);
      this.events.onRepoChanged(root);
    }
    this.sendRepoInfo();
  }

  private addRepo(root: string): void {
    if (this.repos.some((r) => samePath(r.root, root))) return;
    this.repos = [...this.repos, { root, name: path.basename(root) }];
  }

  dispose(): void {
    this.panel.dispose();
  }

  private createSession(root: string): Session {
    const git = new GitClient(root);
    const operations = new Operations(git, {
      onFinished: () => this.refresh(),
      onFilesChanged: () => void this.sendStatus(session),
      onCommitted: (message) => void this.committed(root, message),
      ask: (dialog) => this.ask(dialog),
      open: (hash, isLost) => {
        if (!this.panel.visible) this.reveal();
        this.open({ to: hash, isLost });
      },
      openRebase: (plan) => this.post({ type: 'rebasePlan', payload: plan }),
      onRebaseStarted: () => this.post({ type: 'rebaseStarted' }),
    }, undoStorage(this.context, root));
    const session: Session = { git, operations, workingTreeReads: 0 };
    this.updateWatcher(session);
    return session;
  }

  private updateWatcher(session: Session): void {
    session.watcher?.dispose();
    const enabled = vscode.workspace.getConfiguration('branchscope').get('autoRefresh', true);
    session.watcher = enabled ? new RepoWatcher(session.git, () => void this.repoChanged(session)) : undefined;
  }

  /** Updates the branches and the number of uncommitted changes, which makes the graph read those again. */
  private async sendStatus(session: Session): Promise<void> {
    try {
      await this.sendRepoState(session);
    } catch {
      // The repository can be briefly unreadable while git is writing; the next change retries.
    }
  }

  private async sendRepoState(session: Session): Promise<void> {
    const [repoState, undo] = await Promise.all([session.git.getRepoState(), session.operations.undoHistory.getLast()]);
    if (session === this.session) this.post({ type: 'repoState', payload: { ...repoState, undo: undo?.title } });
  }

  private async sendWorkingTree(session: Session): Promise<void> {
    const read = ++session.workingTreeReads;
    await session.operations.whenFilesSettle();
    if (read !== session.workingTreeReads) return;
    const workingTree = await session.git.getWorkingTree();
    if (session !== this.session || read !== session.workingTreeReads) return;
    const recentMessages = this.context.globalState.get<string[]>(messagesKey(session.git.root), []);
    this.post({ type: 'workingTree', payload: { ...workingTree, recentMessages } });
  }

  /** Lists the earlier positions of HEAD, or of a branch given by its full name. */
  async showReflog(ref: string): Promise<void> {
    if (!this.ready) {
      this.pendingReflog = ref;
      return;
    }
    this.post({ type: 'reflog', payload: { ref, entries: await this.session.git.getReflog(ref) } });
  }

  private async committed(root: string, message: string): Promise<void> {
    this.post({ type: 'committed' });
    const { globalState, workspaceState } = this.context;
    const recent = globalState.get<string[]>(messagesKey(root), []).filter((m) => m !== message);
    await globalState.update(messagesKey(root), [message, ...recent].slice(0, MAX_RECENT_MESSAGES));
    await workspaceState.update(draftKey(root), undefined);
  }

  /** Reloads the graph only if history moved; otherwise just updates the status. */
  private async repoChanged(session: Session): Promise<void> {
    if (!this.ready || session !== this.session) return;
    try {
      const signature = await session.git.getRefsSignature();
      if (session !== this.session) return;
      if (signature !== session.refsSignature) {
        session.refsSignature = signature;
        this.refresh();
      } else {
        await this.sendStatus(session);
      }
    } catch {
      // The repository can be briefly unreadable while git is writing; the next change retries.
    }
  }

  private async updateRepos(): Promise<void> {
    const repos = await discoverRepositories();
    if (repos.length === 0 || this.disposed) return;
    this.repos = repos;
    const current = repos.find((r) => samePath(r.root, this.session.git.root));
    this.show((current ?? repos[0]).root, current ? this.filePath : undefined);
  }

  private post(message: ExtToWebMessage): void {
    if (this.ready && !this.disposed) void this.panel.webview.postMessage(message);
  }

  private sendReview(root: string, key: string): void {
    this.post({ type: 'review', payload: { key, remaining: this.reviews.remaining(root, key) } });
  }

  private sendRepoInfo(): void {
    this.post({
      type: 'repoInfo',
      payload: {
        root: this.session.git.root,
        repos: this.repos,
        filePath: this.filePath,
        draft: this.context.workspaceState.get(draftKey(this.session.git.root), ''),
      },
    });
  }

  private async receive(message: WebToExtMessage): Promise<void> {
    try {
      await this.handle(message, this.session);
    } catch (err) {
      void vscode.window.showErrorMessage(`BranchScope: ${(err as Error).message}`);
    }
  }

  private async handle(message: WebToExtMessage, session: Session): Promise<void> {
    if (this.dialogs.handle(message)) return;
    // A list that is being read now would undo this click on the screen. Another one is read afterwards.
    if (message.type === 'stage' || message.type === 'unstage') session.workingTreeReads++;
    const { git } = session;
    switch (message.type) {
      case 'ready':
        this.ready = true;
        this.post({ type: 'settings', payload: readGraphSettings() });
        this.post({ type: 'uiState', payload: this.context.globalState.get<Partial<UiState>>(UI_STATE_KEY, {}) });
        this.sendRepoInfo();
        if (this.toOpen) this.open(this.toOpen);
        this.dialogs.show();
        if (this.pendingReflog) await this.showReflog(this.pendingReflog);
        return;

      case 'selectRepo': {
        // Only switch to repositories offered by the extension itself.
        const repo = this.repos.find((r) => r.root === message.payload.root);
        if (repo) this.show(repo.root);
        return;
      }

      case 'requestCommits': {
        const { requestId, offset, limit, query } = message.payload;
        session.reading?.abort();
        const reading = (session.reading = new AbortController());
        try {
          if (offset === 0) session.refsSignature = await git.getRefsSignature();
          const result = await git.getLog(query, offset, limit, readLogOptions(), reading.signal);
          if (!reading.signal.aborted) this.post({ type: 'commits', payload: { requestId, offset, ...result } });
        } catch (err) {
          if (!reading.signal.aborted) this.post({ type: 'commitsFailed', payload: { requestId, message: (err as Error).message } });
        }
        return;
      }

      case 'requestRepoState':
        await this.sendRepoState(session);
        return;

      case 'requestCommitDetails':
        this.post({ type: 'commitDetails', payload: await git.getCommitDetail(message.payload.hash, message.payload.isStash) });
        this.sendReview(git.root, message.payload.hash);
        return;

      case 'requestComparison': {
        const { from, to } = message.payload;
        this.post({ type: 'comparison', payload: { from, to, ...(await git.getChangedFiles(from, to)) } });
        this.sendReview(git.root, `${from}..${to}`);
        return;
      }

      case 'requestFileMatches': {
        const { text, query } = message.payload;
        this.post({ type: 'fileMatches', payload: { text, hashes: await git.findCommitsByFile(text, query, readLogOptions()) } });
        return;
      }

      case 'openFileDiff':
        await openFileDiff(git.root, message.payload.from, message.payload.to, message.payload.file);
        return;

      case 'requestWorkingTree':
        await this.sendWorkingTree(session);
        return;

      case 'openWorkingTreeDiff':
        await openWorkingTreeDiff(git.root, message.payload.file, message.payload.staged);
        return;

      case 'stageLines': {
        const { canStageLines } = await openWorkingTreeDiff(git.root, message.payload.file, false);
        void vscode.window.showInformationMessage(
          canStageLines
            ? 'BranchScope: Select lines on the right side, then right-click and choose "Stage Selected Ranges".'
            : 'BranchScope: Staging single lines needs VS Code\'s built-in Git extension, which is disabled for this repository.'
        );
        return;
      }

      case 'openMergeEditor':
        await openMergeEditor(git.root, message.payload.path);
        return;

      case 'saveDraft':
        await this.context.workspaceState.update(draftKey(message.payload.root), message.payload.message || undefined);
        return;

      case 'requestContaining': {
        const { hash } = message.payload;
        this.post({ type: 'containing', payload: { hash, ...(await git.getContaining(hash)) } });
        return;
      }

      case 'showTag': {
        const { name } = message.payload;
        const tag = await git.getTag(name);
        if (tag) this.post({ type: 'tagDetails', payload: tag });
        else void vscode.window.showInformationMessage(`BranchScope: "${name}" is a lightweight tag without details.`);
        return;
      }

      case 'startReview':
        await this.reviews.start(git.root, message.payload.key, message.payload.files);
        this.sendReview(git.root, message.payload.key);
        return;

      case 'setReviewed': {
        const { key, path: filePath, reviewed } = message.payload;
        await this.reviews.setReviewed(git.root, key, filePath, reviewed);
        this.sendReview(git.root, key);
        return;
      }

      case 'endReview':
        await this.reviews.end(git.root, message.payload.key);
        this.sendReview(git.root, message.payload.key);
        return;

      case 'saveUiState':
        await this.context.globalState.update(UI_STATE_KEY, message.payload);
        return;

      case 'openFile':
        await openWorkingFile(git.root, message.payload.path);
        return;

      case 'openPatch':
        await openPatch(git.root, message.payload.from, message.payload.to);
        return;

      case 'blame':
        if (message.payload.hash === UNCOMMITTED) await this.blame.openWorkingFile(git.root, message.payload.path);
        else await this.blame.open(git.root, message.payload.hash, message.payload.path);
        return;

      case 'requestFiles': {
        const { hash } = message.payload;
        this.post({ type: 'files', payload: { hash, ...(await git.getFiles(hash)) } });
        return;
      }

      case 'requestReflog':
        await this.showReflog(message.payload.ref);
        return;

      case 'openFileAtRevision':
        await openFileAtRevision(git.root, message.payload.hash, message.payload.path);
        return;

      case 'compareWithWorkingFile':
        await compareWithWorkingFile(git.root, message.payload.hash, message.payload.path);
        return;

      case 'copyText':
        await vscode.env.clipboard.writeText(message.payload.text);
        vscode.window.setStatusBarMessage(`$(check) Copied ${message.payload.text.slice(0, 60)}`, 3000);
        return;

      case 'openSettings':
        await vscode.commands.executeCommand('branchscope.openSettings');
        return;

      case 'openSourceControl':
        await vscode.commands.executeCommand('workbench.view.scm');
        return;

      case 'openRemote':
        await openCommitOnRemote(git, message.payload.hash);
        return;

      default:
        await session.operations.handle(message);
    }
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
  <style>html, body, #root { height: 100%; margin: 0; padding: 0; overflow: hidden; }</style>
</head>
<body>
  <div id="root"></div>
  <script nonce="${nonce}" src="${webview.asWebviewUri(script)}"></script>
</body>
</html>`;
}
