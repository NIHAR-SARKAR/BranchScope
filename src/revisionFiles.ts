import * as vscode from 'vscode';
import { GitClient } from './git/gitClient';

export const SCHEME = 'branchscope';

const MAX_CACHED = 20;

/** What an address with our scheme stands for. */
export type RevisionSource =
  /** A file at a commit, or in the staging area when `ref` is empty. */
  | { root: string; ref: string; path: string; time?: number }
  /** All changes of a commit, or between two, as text. */
  | { root: string; patch: { from?: string; to: string }; time?: number };

/** `time` makes the address of something that changes unique, because VS Code keeps what it has read before. */
export function revisionUri(filePath: string, source?: RevisionSource): vscode.Uri {
  return vscode.Uri.from({ scheme: SCHEME, path: `/${filePath}`, query: source ? JSON.stringify(source) : '' });
}

/** Undefined for other addresses, and for a file that does not exist on one side of a comparison. */
export function readRevisionUri(uri: vscode.Uri): RevisionSource | undefined {
  return uri.scheme === SCHEME && uri.query ? (JSON.parse(uri.query) as RevisionSource) : undefined;
}

export function readRevision(source: RevisionSource): Promise<Uint8Array> {
  const git = new GitClient(source.root);
  return 'patch' in source ? git.getPatchText(source.patch.from, source.patch.to) : git.getFileBytes(source.ref, source.path);
}

const unsupported = () => {
  throw vscode.FileSystemError.NoPermissions('Earlier versions cannot be changed.');
};

/** Lets VS Code open earlier versions like files, including pictures and other encodings. */
export class RevisionFiles implements vscode.FileSystemProvider {
  static register(): vscode.Disposable {
    return vscode.workspace.registerFileSystemProvider(SCHEME, new RevisionFiles(), { isReadonly: true, isCaseSensitive: true });
  }

  readonly onDidChangeFile = new vscode.EventEmitter<vscode.FileChangeEvent[]>().event;
  /** VS Code asks for the size first and for the content right after it. */
  private readonly cache = new Map<string, Promise<Uint8Array>>();

  readFile(uri: vscode.Uri): Promise<Uint8Array> {
    const key = uri.toString();
    let content = this.cache.get(key);
    if (!content) {
      content = this.load(uri);
      this.cache.set(key, content);
      content.catch(() => this.cache.delete(key));
      if (this.cache.size > MAX_CACHED) this.cache.delete(this.cache.keys().next().value!);
    }
    return content;
  }

  private async load(uri: vscode.Uri): Promise<Uint8Array> {
    const source = readRevisionUri(uri);
    if (!source) return new Uint8Array();
    try {
      return await readRevision(source);
    } catch (err) {
      throw vscode.FileSystemError.Unavailable(`BranchScope could not read this version: ${(err as Error).message}`);
    }
  }

  async stat(uri: vscode.Uri): Promise<vscode.FileStat> {
    return { type: vscode.FileType.File, ctime: 0, mtime: 1, size: (await this.readFile(uri)).byteLength };
  }

  watch(): vscode.Disposable {
    return new vscode.Disposable(() => undefined);
  }

  readDirectory = (): [string, vscode.FileType][] => [];
  createDirectory = unsupported;
  writeFile = unsupported;
  delete = unsupported;
  rename = unsupported;
}
