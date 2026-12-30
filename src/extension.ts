import * as path from 'path';
import * as vscode from 'vscode';
import { BlameNotes } from './blame';
import { GitClient } from './git/gitClient';
import { setGitPath } from './git/run';
import { GraphPanel, PANEL_TYPE, undoStorage } from './graphPanel';
import { Operations } from './operations';
import { discoverRepositories, findRoot, locateFile, locateFolder, samePath } from './repositories';
import { Reviews } from './reviews';
import { RevisionFiles } from './revisionFiles';
import { configuredGitPaths } from './settings';
import { UNCOMMITTED } from './shared/messages';
import { DashboardViewProvider } from './views/dashboard';

export function activate(context: vscode.ExtensionContext): void {
  let panel: GraphPanel | undefined;

  const showPanel = async (
    root?: string,
    filePath?: string,
    restored?: vscode.WebviewPanel
  ): Promise<GraphPanel | undefined> => {
    if (panel) {
      if (root) panel.show(root, filePath);
      panel.reveal();
      return panel;
    }

    if (!(await findGit())) {
      void vscode.window.showErrorMessage('BranchScope: Git not found in PATH. Please install Git.');
      return undefined;
    }
    const repos = await discoverRepositories();
    const initial = root ?? (await activeFileRoot()) ?? repos[0]?.root;
    if (!initial) {
      void vscode.window.showErrorMessage('BranchScope: No Git repository found in the workspace.');
      return undefined;
    }
    // Another command may have opened it while git was being queried.
    if (!panel) {
      panel = new GraphPanel(
        context,
        repos,
        initial,
        filePath,
        blame,
        {
          onDispose: () => {
            panel = undefined;
          },
          onRepoChanged: (shown) => dashboard.show(shown),
        },
        restored
      );
      dashboard.show(initial);
    }
    return panel;
  };

  const dashboard = new DashboardViewProvider(
    context.extensionUri,
    context.workspaceState,
    async () => {
      if (!(await findGit())) throw new Error('Git not found in PATH. Please install Git.');
      return panel?.root ?? (await activeFileRoot()) ?? (await discoverRepositories())[0]?.root;
    },
    async (stash) => (await getOperations())?.tagsAndStashes.applyStash('apply', stash)
  );

  /** Opens the graph of a repository, without starting over when it is already shown. */
  const showRepository = async (root: string): Promise<GraphPanel | undefined> => {
    if (!panel || !samePath(panel.root, root)) return showPanel(root);
    panel.reveal();
    return panel;
  };

  let withoutGraph: { root: string; operations: Operations } | undefined;
  /** Actions that work without the graph, which opens only when they have a question or meet a conflict. */
  const getOperations = async (): Promise<Operations | undefined> => {
    const root = panel?.root ?? dashboard.root ?? (await activeFileRoot()) ?? (await discoverRepositories())[0]?.root;
    if (!root) return (await showPanel())?.operations;
    if (panel) return panel.operations;
    if (!(await findGit())) return undefined;
    if (withoutGraph?.root === root) return withoutGraph.operations;
    const operations = new Operations(
      new GitClient(root),
      {
        onFinished: () => dashboard.refresh(),
        onFilesChanged: () => dashboard.refresh(),
        onCommitted: () => undefined,
        ask: async (dialog) => (await showRepository(root))?.ask(dialog),
        open: async (hash, isLost) => (await showRepository(root))?.open({ to: hash, isLost }),
        // Rebases are only planned in the graph.
        openRebase: () => undefined,
        onRebaseStarted: () => undefined,
      },
      undoStorage(context, root)
    );
    withoutGraph = { root, operations };
    return operations;
  };

  const chooseRepository = async () => {
    const repos = await discoverRepositories();
    const picked = await vscode.window.showQuickPick(
      repos.map(({ root, name }) => ({ label: name, description: root, root })),
      { placeHolder: 'Repository to show' }
    );
    if (!picked) return;
    if (panel) panel.show(picked.root);
    dashboard.show(picked.root);
  };

  const blame = new BlameNotes(async (root, hash) => {
    if (!(await findRoot(root))) return;
    (await showPanel(root))?.open({ to: hash, isLost: (await new GitClient(root).findLost([hash])).has(hash) });
  });

  const activeFileRoot = async (): Promise<string | undefined> => {
    const uri = vscode.window.activeTextEditor?.document.uri;
    return uri?.scheme === 'file' ? findRoot(path.dirname(uri.fsPath)) : undefined;
  };

  const showFileHistory = async (resource?: vscode.Uri) => {
    const editor = vscode.window.activeTextEditor ?? vscode.window.visibleTextEditors[0];
    const uri = resource instanceof vscode.Uri ? resource : editor?.document.uri;
    if (uri?.scheme !== 'file') {
      void vscode.window.showWarningMessage('BranchScope: Open a file to see its history.');
      return;
    }
    const isFolder = !!((await vscode.workspace.fs.stat(uri)).type & vscode.FileType.Directory);
    const directory = isFolder ? uri.fsPath : path.dirname(uri.fsPath);
    const root = await findRoot(directory);
    if (!root) {
      void vscode.window.showWarningMessage('BranchScope: This file is not in a Git repository.');
      return;
    }
    // The top folder has the history of the whole repository.
    await showPanel(root, (isFolder ? await locateFolder(directory) : await locateFile(uri.fsPath)) || undefined);
  };

  const withPanel = (action: (panel: GraphPanel) => void) => async () => {
    const opened = await showPanel();
    if (opened) action(opened);
  };

  const withOperations = (
    action: (operations: Operations) => Promise<void>,
    find = async () => (await showPanel())?.operations
  ) => async () => {
    try {
      const operations = await find();
      if (operations) await action(operations);
    } catch (err) {
      void vscode.window.showErrorMessage(`BranchScope: ${(err as Error).message}`);
    }
  };

  const reviews = new Reviews(context.globalState);

  const resumeReview = async () => {
    const items = reviews.list().map((review) => ({
      label: review.key.split('..').map((hash) => hash.slice(0, 7)).join(' ↔ '),
      description: path.basename(review.root),
      detail: `${review.total - review.remaining.length} of ${review.total} files reviewed`,
      review,
    }));
    if (items.length === 0) {
      void vscode.window.showInformationMessage('BranchScope: No code review is in progress.');
      return;
    }
    const picked = await vscode.window.showQuickPick(items, { placeHolder: 'Code review to resume' });
    if (!picked) return;
    const hashes = picked.review.key.split('..');
    const opened = await showPanel(picked.review.root);
    opened?.open(hashes.length === 2 ? { from: hashes[0], to: hashes[1] } : { to: hashes[0] });
  };

  const statusBarItem = vscode.window.createStatusBarItem(vscode.StatusBarAlignment.Left);
  statusBarItem.text = '$(git-branch) BranchScope';
  statusBarItem.tooltip = 'Open the commit graph';
  statusBarItem.command = 'branchscope.open';
  const updateStatusBar = () => {
    if (vscode.workspace.getConfiguration('branchscope').get('showStatusBarItem', true)) statusBarItem.show();
    else statusBarItem.hide();
  };
  updateStatusBar();

  const command = vscode.commands.registerCommand;
  context.subscriptions.push(
    command('branchscope.open', () => showPanel()),
    command('branchscope.refresh', () => {
      panel?.refresh();
      dashboard.refresh();
    }),
    command('branchscope.openCommit', async (root: string, hash?: string) => {
      const opened = await showRepository(root);
      if (hash) opened?.open({ to: hash });
    }),
    // Run from the right-click menu of a commit in the side bar.
    command('branchscope.copyHash', async (entry?: { hash?: string }) => {
      if (entry?.hash) await vscode.env.clipboard.writeText(entry.hash);
    }),
    command('branchscope.chooseRepository', chooseRepository),
    command('branchscope.toggleRemotes', withPanel((p) => p.toggleRemotes())),
    command('branchscope.openSettings', () =>
      vscode.commands.executeCommand('workbench.action.openSettings', 'branchscope')
    ),
    command('branchscope.showFileHistory', showFileHistory),
    command('branchscope.addTag', withOperations((o) => o.tagsAndStashes.addTag('HEAD'))),
    command('branchscope.deleteTag', withOperations((o) => o.tagsAndStashes.pickAndDeleteTag())),
    command('branchscope.commit', withPanel((p) => p.open({ to: UNCOMMITTED }))),
    command('branchscope.fetch', withOperations((o) => o.remotes.fetch(), getOperations)),
    command('branchscope.pull', withOperations((o) => o.remotes.pull(), getOperations)),
    command('branchscope.push', withOperations((o) => o.remotes.push(), getOperations)),
    command('branchscope.stash', withOperations((o) => o.tagsAndStashes.stashChanges())),
    command('branchscope.undo', withOperations((o) => o.history.undo())),
    command('branchscope.goToCommit', withOperations((o) => o.files.goTo())),
    command('branchscope.applyPatch', withOperations((o) => o.patches.apply())),
    command('branchscope.createPatch', withOperations((o) => o.patches.create([]))),
    command('branchscope.showReflog', withPanel((p) => void p.showReflog('HEAD'))),
    command('branchscope.manageRemotes', withOperations((o) => o.remotes.manage())),
    command('branchscope.resumeReview', resumeReview),
    command('branchscope.endAllReviews', async () => {
      await reviews.endAll();
      panel?.refresh();
    }),
    statusBarItem,
    vscode.workspace.onDidChangeConfiguration((e) => {
      if (e.affectsConfiguration('branchscope.showStatusBarItem')) updateStatusBar();
    }),
    vscode.window.registerWebviewPanelSerializer(PANEL_TYPE, {
      deserializeWebviewPanel: async (restored) => {
        // Without a repository there is nothing to restore.
        if (panel || !(await showPanel(undefined, undefined, restored))) restored.dispose();
      },
    }),
    dashboard,
    RevisionFiles.register(),
    blame,
    { dispose: () => panel?.dispose() }
  );
}

/** Uses the first working Git among VS Code's `git.path` setting and the PATH. */
async function findGit(): Promise<boolean> {
  for (const candidate of [...configuredGitPaths(), 'git']) {
    setGitPath(candidate);
    if (await GitClient.isGitInstalled()) return true;
  }
  return false;
}

export function deactivate(): void {}
