import * as React from 'react';
import { useMemo, useState } from 'react';
import { closeFiles, post } from '../controller';
import { Icon } from '../icons';
import { useGraphStore } from '../store/graphStore';
import { buildFileTree, type FolderNode } from '../utils/fileTree';
import { showMenu } from './ContextMenu';
import { fileVersionMenu, folderMenu } from './menus';

const MAX_FOUND = 300;

interface Entry {
  path: string;
  isSubmodule: boolean;
}

/** All files as they were at a commit. */
export const FilesView: React.FC = () => {
  const { hash, files } = useGraphStore((s) => s.browse)!;
  const [expanded, setExpanded] = useState<Set<string>>(new Set());
  const [filter, setFilter] = useState('');
  const entries = useMemo(
    (): Entry[] => [
      ...(files?.paths ?? []).map((path) => ({ path, isSubmodule: false })),
      ...(files?.submodules ?? []).map((path) => ({ path, isSubmodule: true })),
    ],
    [files]
  );
  const tree = useMemo(() => buildFileTree(entries), [entries]);
  const query = filter.trim().toLowerCase();
  const found = useMemo(() => (query ? entries.filter((e) => e.path.toLowerCase().includes(query)) : []), [entries, query]);

  const renderFile = ({ path, isSubmodule }: Entry, name: string, depth: number) => {
    const open = () => !isSubmodule && post({ type: 'openFileAtRevision', payload: { hash, path } });
    return (
      <div
        key={path}
        className="file"
        style={{ paddingLeft: depth * 14 + 4 }}
        role="button"
        tabIndex={0}
        title={isSubmodule ? `${path} (submodule)` : path}
        onClick={open}
        onKeyDown={(e) => e.key === 'Enter' && open()}
        onContextMenu={(e) => (isSubmodule ? e.preventDefault() : showMenu(e, fileVersionMenu(hash, path)))}
      >
        <Icon name={isSubmodule ? 'link' : 'file'} size={13} />
        <span className="file-name grow ellipsis">{name}</span>
      </div>
    );
  };

  const renderContents = (folder: FolderNode<Entry>, depth: number): React.ReactNode => (
    <>
      {folder.folders.map((child) => {
        const isOpen = expanded.has(child.path);
        const toggle = () => {
          const next = new Set(expanded);
          if (!next.delete(child.path)) next.add(child.path);
          setExpanded(next);
        };
        return (
          <React.Fragment key={`folder:${child.path}`}>
            <div
              className="folder"
              style={{ paddingLeft: depth * 14 + 4 }}
              role="button"
              tabIndex={0}
              aria-expanded={isOpen}
              onClick={toggle}
              onKeyDown={(e) => e.key === 'Enter' && toggle()}
              onContextMenu={(e) => showMenu(e, folderMenu(child.path))}
            >
              <Icon name={isOpen ? 'down' : 'right'} size={12} />
              <span className="ellipsis">{child.name}</span>
            </div>
            {isOpen && renderContents(child, depth + 1)}
          </React.Fragment>
        );
      })}
      {folder.files.map((file) => renderFile(file, file.path.split('/').pop()!, depth))}
    </>
  );

  return (
    <>
      <button className="link back" onClick={closeFiles}>
        ‹ Back to commit {hash.slice(0, 7)}
      </button>
      {files ? (
        <>
          <input
            type="text"
            className="input"
            placeholder={`Find in ${entries.length} files`}
            aria-label="Find a file"
            value={filter}
            onChange={(e) => setFilter(e.target.value)}
          />
          <div className="files-tree">
            {query ? found.slice(0, MAX_FOUND).map((e) => renderFile(e, e.path, 0)) : renderContents(tree, 0)}
            {found.length > MAX_FOUND && <div className="muted">… and {found.length - MAX_FOUND} more</div>}
            {query && found.length === 0 && <div className="muted">No file with this name</div>}
          </div>
        </>
      ) : (
        <div className="muted">Loading…</div>
      )}
    </>
  );
};
