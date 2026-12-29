import type { ChangedFile } from '../../shared/messages';

export interface FolderNode<T extends { path: string } = ChangedFile> {
  name: string;
  path: string;
  folders: FolderNode<T>[];
  files: T[];
}

/** Groups files by folder. Folders that only contain one folder are joined with it. */
export function buildFileTree<T extends { path: string }>(files: T[]): FolderNode<T> {
  const root: FolderNode<T> = { name: '', path: '', folders: [], files: [] };
  for (const file of files) {
    let folder = root;
    for (const name of file.path.split('/').slice(0, -1)) {
      let next = folder.folders.find((f) => f.name === name);
      if (!next) {
        next = { name, path: folder.path ? `${folder.path}/${name}` : name, folders: [], files: [] };
        folder.folders.push(next);
      }
      folder = next;
    }
    folder.files.push(file);
  }
  return { ...root, folders: root.folders.map(compact).sort(byName) };
}

const byName = (a: { name: string }, b: { name: string }) => a.name.localeCompare(b.name);

function compact<T extends { path: string }>(folder: FolderNode<T>): FolderNode<T> {
  let current = folder;
  while (current.files.length === 0 && current.folders.length === 1) {
    const [only] = current.folders;
    current = { ...only, name: `${current.name}/${only.name}` };
  }
  return { ...current, folders: current.folders.map(compact).sort(byName) };
}
