import * as path from 'path';
import * as vscode from 'vscode';
import { GitClient } from './git/gitClient';
import { getGitApi } from './repositories';
import { UNCOMMITTED, type ChangedFile } from './shared/messages';

const SCHEME = 'branchscope';

interface Source {
  root: string;
  /** Empty for the staging area. */
  ref: string;
  path: string;
  /** Makes the address unique, because VS Code keeps showing what it has read before. */
  time?: number;
}

/** Serves file contents at a given commit to VS Code's diff editor. */
export class DiffContentProvider implements vscode.TextDocumentContentProvider {
  static register(): vscode.Disposable {
    return vscode.workspace.registerTextDocumentContentProvider(SCHEME, new DiffContentProvider());
  }

  async provideTextDocumentContent(uri: vscode.Uri): Promise<string> {
    // No query: the file does not exist on this side.
    if (!uri.query) return '';
    const source = JSON.parse(uri.query) as Source;
    try {
      return await new GitClient(source.root).getFileContent(source.ref, source.path);
    } catch (err) {
      return `BranchScope could not read this file: ${(err as Error).message}`;
    }
  }
}

function contentUri(filePath: string, source?: Source): vscode.Uri {
  return vscode.Uri.from({ scheme: SCHEME, path: `/${filePath}`, query: source ? JSON.stringify(source) : '' });
}

export async function openFileDiff(root: string, from: string | undefined, to: string, file: ChangedFile): Promise<void> {
  const oldPath = file.oldPath ?? file.path;
  const left = contentUri(oldPath, from && file.status !== 'A' && file.status !== 'U' && !file.revision ? { root, ref: from, path: oldPath } : undefined);
  const right =
    to === UNCOMMITTED && file.status !== 'D'
      ? workingFile(root, file.path)
      : contentUri(file.path, file.status !== 'D' ? { root, ref: file.revision ?? to, path: file.path } : undefined);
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
      : contentUri(filePath, { root, ref, path: filePath, time: Date.now() });

  if (file.status === 'U') {
    await openWorkingFile(root, file.path);
  } else if (staged) {
    const left = file.status === 'A' ? contentUri(file.path) : at(file.oldPath ?? file.path, 'HEAD');
    await showDiff(left, file.status === 'D' ? contentUri(file.path) : at(file.path, ''), file.path, 'Staged');
  } else {
    await showDiff(at(file.oldPath ?? file.path, ''), file.status === 'D' ? contentUri(file.path) : uri, file.path, 'Not Staged');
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
  const left = contentUri(filePath, { root, ref: hash, path: filePath });
  await showDiff(left, workingFile(root, filePath), filePath, `${hash.slice(0, 7)} ↔ Working Tree`);
}

export async function openFileAtRevision(root: string, hash: string, filePath: string): Promise<void> {
  await vscode.window.showTextDocument(contentUri(filePath, { root, ref: hash, path: filePath }), showOptions());
}

export async function openWorkingFile(root: string, filePath: string): Promise<void> {
  await vscode.commands.executeCommand('vscode.open', workingFile(root, filePath), showOptions());
}

function workingFile(root: string, filePath: string): vscode.Uri {
  return vscode.Uri.file(path.join(root, filePath));
}

function showOptions(): vscode.TextDocumentShowOptions {
  const beside = vscode.workspace.getConfiguration('branchscope').get('openFilesBeside', true);
  return { preview: true, viewColumn: beside ? vscode.ViewColumn.Beside : vscode.ViewColumn.Active };
}

async function showDiff(left: vscode.Uri, right: vscode.Uri, filePath: string, range: string): Promise<void> {
  await vscode.commands.executeCommand('vscode.diff', left, right, `${path.basename(filePath)} (${range})`, showOptions());
}
