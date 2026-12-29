import * as path from 'path';
import * as vscode from 'vscode';
import { GitClient } from './git/gitClient';
import type { RepoEntry } from './shared/messages';

/** The part of the built-in Git extension's API used here. */
interface GitApi {
  repositories: { rootUri: vscode.Uri }[];
  getRepository(uri: vscode.Uri): object | null;
  /** Address of a file at a commit, or in the staging area when `ref` is `~` or empty. */
  toGitUri(uri: vscode.Uri, ref: string): vscode.Uri;
}
interface GitExtension {
  getAPI(version: 1): GitApi;
}

export function samePath(a: string, b: string): boolean {
  return pathKey(a) === pathKey(b);
}

function pathKey(p: string): string {
  const normalized = path.normalize(p);
  return process.platform === 'win32' ? normalized.toLowerCase() : normalized;
}

/** Finds the repositories of all workspace folders, plus nested ones VS Code already knows. */
export async function discoverRepositories(): Promise<RepoEntry[]> {
  const folders = (vscode.workspace.workspaceFolders ?? []).filter((f) => f.uri.scheme === 'file');
  const roots = (await Promise.all(folders.map((f) => findRoot(f.uri.fsPath)))).filter((r): r is string => !!r);
  roots.push(...(await builtInGitRoots()));

  const unique = new Map<string, RepoEntry>();
  for (const root of roots) {
    const key = pathKey(root);
    if (!unique.has(key)) unique.set(key, { root, name: path.basename(root) });
  }
  return [...unique.values()];
}

export async function findRoot(directory: string): Promise<string | undefined> {
  try {
    return await GitClient.findRepoRoot(directory);
  } catch {
    return undefined;
  }
}

/** Undefined when the built-in Git extension is disabled. */
export async function getGitApi(): Promise<GitApi | undefined> {
  try {
    const extension = vscode.extensions.getExtension<GitExtension>('vscode.git');
    return extension && (extension.isActive ? extension.exports : await extension.activate()).getAPI(1);
  } catch {
    return undefined;
  }
}

async function builtInGitRoots(): Promise<string[]> {
  return ((await getGitApi())?.repositories ?? []).map((r) => path.normalize(r.rootUri.fsPath));
}
