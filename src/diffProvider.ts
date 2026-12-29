import * as path from 'path';
import * as vscode from 'vscode';
import { getGitApi } from './repositories';
import { revisionUri } from './revisionFiles';
import { UNCOMMITTED, type ChangedFile } from './shared/messages';

export async function openFileDiff(root: string, from: string | undefined, to: string, file: ChangedFile): Promise<void> {
  const oldPath = file.oldPath ?? file.path;
  const left = revisionUri(oldPath, from && file.status !== 'A' && file.status !== 'U' && !file.revision ? { root, ref: from, path: oldPath } : undefined);
  const right =
    to === UNCOMMITTED && file.status !== 'D'
      ? workingFile(root, file.path)
      : revisionUri(file.path, file.status !== 'D' ? { root, ref: file.revision ?? to, path: file.path } : undefined);
  const toName = to === UNCOMMITTED ? 'Working Tree' : to.slice(0, 7);
  await showDiff(left, right, file.path, from ? `${from.slice(0, 7)} ↔ ${toName}` : toName);
}

/**
 * Compares the staging area with the working file, or with the last commit.
 * Single lines can be staged and unstaged in it when VS Code's Git extension is enabled.
 */
export async function openWorkingTreeDiff(root: string, file: ChangedFile, staged: boolean): Promise<{ canStageLines: boolean }> {
  const uri = workingFile(root, file.path);
  const api = await getGitApi();
  const canStageLines = !!api?.getRepository(uri);
  const at = (filePath: string, ref: '' | 'HEAD') =>
    canStageLines
      ? api!.toGitUri(workingFile(root, filePath), ref || (staged ? '' : '~'))
      : revisionUri(filePath, { root, ref, path: filePath, time: Date.now() });

  if (file.status === 'U') {
    await openWorkingFile(root, file.path);
  } else if (staged) {
    const left = file.status === 'A' ? revisionUri(file.path) : at(file.oldPath ?? file.path, 'HEAD');
    await showDiff(left, file.status === 'D' ? revisionUri(file.path) : at(file.path, ''), file.path, 'Staged');
  } else {
    await showDiff(at(file.oldPath ?? file.path, ''), file.status === 'D' ? revisionUri(file.path) : uri, file.path, 'Not Staged');
  }
  return { canStageLines };
}

export async function openMergeEditor(root: string, filePath: string): Promise<void> {
  const uri = workingFile(root, filePath);
  // The merge editor belongs to VS Code's Git extension; the plain editor also offers to accept a side.
  if ((await getGitApi())?.getRepository(uri)) await vscode.commands.executeCommand('git.openMergeEditor', uri);
  else await openWorkingFile(root, filePath);
}

export async function compareWithWorkingFile(root: string, hash: string, filePath: string): Promise<void> {
  const left = revisionUri(filePath, { root, ref: hash, path: filePath });
  await showDiff(left, workingFile(root, filePath), filePath, `${hash.slice(0, 7)} ↔ Working Tree`);
}

/** Opens a file with the editor VS Code uses for its type, such as the one for pictures. */
export async function openFileAtRevision(root: string, hash: string, filePath: string): Promise<void> {
  const uri = revisionUri(filePath, { root, ref: hash, path: filePath });
  await vscode.commands.executeCommand('vscode.open', uri, showOptions(), `${path.basename(filePath)} (${hash.slice(0, 7)})`);
}

/** Shows all changes of a commit, or between two, as one text. */
export async function openPatch(root: string, from: string | undefined, to: string): Promise<void> {
  const isWorkingTree = to === UNCOMMITTED;
  const nameOf = (hash: string) => (hash === UNCOMMITTED ? 'working-tree' : hash.slice(0, 7));
  const name = `${from ? `${nameOf(from)}..` : ''}${nameOf(to)}.diff`;
  const uri = revisionUri(name, { root, patch: { from, to }, ...(isWorkingTree ? { time: Date.now() } : {}) });
  await vscode.window.showTextDocument(await vscode.workspace.openTextDocument(uri), showOptions());
}

export async function openWorkingFile(root: string, filePath: string): Promise<void> {
  await vscode.commands.executeCommand('vscode.open', workingFile(root, filePath), showOptions());
}

function workingFile(root: string, filePath: string): vscode.Uri {
  return vscode.Uri.file(path.join(root, filePath));
}

export function showOptions(): vscode.TextDocumentShowOptions {
  const beside = vscode.workspace.getConfiguration('branchscope').get('openFilesBeside', true);
  // Files opened from another file replace it, so that only the graph gets a second column.
  const input = vscode.window.tabGroups.activeTabGroup.activeTab?.input;
  const isFromGraph = input instanceof vscode.TabInputWebview;
  return { preview: true, viewColumn: beside && isFromGraph ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active };
}

async function showDiff(left: vscode.Uri, right: vscode.Uri, filePath: string, range: string): Promise<void> {
  await vscode.commands.executeCommand('vscode.diff', left, right, `${path.basename(filePath)} (${range})`, showOptions());
}
