import { forwardRef } from 'react';
import { UNCOMMITTED } from '../../shared/messages';
import { closeFileHistory, post, refresh, scrollToCommit, selectCommit, setSearch, setZoom, updateUi } from '../controller';
import { Icon, IconButton } from '../icons';
import { useGraphStore } from '../store/graphStore';
import type { SearchScope } from '../utils/search';
import { showMenu, type MenuItem } from './ContextMenu';

interface ToolbarProps {
  isSidebarOpen: boolean;
  onToggleSidebar: () => void;
  onFitWidth: () => void;
  matchCount: number | null;
  /** Jumps to the next (1) or previous (-1) match. */
  onJump: (direction: 1 | -1) => void;
}

/** The forwarded ref points at the search field. */
export const Toolbar = forwardRef<HTMLInputElement, ToolbarProps>((props, searchRef) => {
  const { matchCount, onJump } = props;
  const root = useGraphStore((s) => s.root);
  const repos = useGraphStore((s) => s.repos);
  const status = useGraphStore((s) => s.repoState?.status);
  const current = useGraphStore((s) => s.repoState?.branches.find((b) => b.current));
  const undo = useGraphStore((s) => s.repoState?.undo);
  const hasRemote = useGraphStore((s) => (s.repoState?.remotes.length ?? 0) > 0);
  const fileHistoryPath = useGraphStore((s) => s.fileHistoryPath);
  const searchText = useGraphStore((s) => s.searchText);
  const searchScope = useGraphStore((s) => s.searchScope);

  return (
    <header className="toolbar">
      <div className="group">
        <IconButton icon="sidebar" label="Branches, Tags and Stashes" active={props.isSidebarOpen} onClick={props.onToggleSidebar} />
        {repos.length > 1 ? (
          <select
            className="repo"
            title="Repository"
            value={root ?? undefined}
            onChange={(e) => post({ type: 'selectRepo', payload: { root: e.target.value } })}
          >
            {repos.map((repo) => (
              <option key={repo.root} value={repo.root} title={repo.root}>
                {repo.name}
              </option>
            ))}
          </select>
        ) : (
          <span className="repo-name ellipsis" title={root ?? undefined}>
            {repos[0]?.name}
          </span>
        )}
        {status?.head && (
          <button className="pill" title="Go to the checked-out commit" onClick={() => scrollToCommit(status.head!)}>
            <Icon name={status.branch ? 'branch' : 'target'} size={13} />
            <span className="ellipsis">{status.branch ?? `Detached at ${status.head.slice(0, 7)}`}</span>
          </button>
        )}
        {fileHistoryPath && (
          <span className="pill static" title={`History of ${fileHistoryPath}`}>
            <Icon name="file" size={13} />
            <span className="ellipsis">{fileHistoryPath.split('/').pop()}</span>
            <button className="icon-button" style={{ height: 18, padding: 0 }} title="Show the whole history" onClick={closeFileHistory}>
              <Icon name="close" size={12} />
            </button>
          </span>
        )}
      </div>

      <div className="search">
        <Icon name="search" size={14} />
        <input
          ref={searchRef}
          type="text"
          aria-label="Search commits"
          placeholder="Search commits"
          value={searchText}
          onChange={(e) => setSearch(e.target.value, searchScope)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onJump(e.shiftKey ? -1 : 1);
            if (e.key === 'Escape') {
              e.stopPropagation();
              setSearch('', searchScope);
              e.currentTarget.blur();
            }
          }}
        />
        {matchCount !== null && (
          <>
            <span className="muted" style={{ fontSize: 11, whiteSpace: 'nowrap' }} title="Among the commits loaded so far">
              {matchCount} found
            </span>
            <IconButton icon="up" label="Previous Match (Shift+Enter)" disabled={!matchCount} onClick={() => onJump(-1)} />
            <IconButton icon="down" label="Next Match (Enter)" disabled={!matchCount} onClick={() => onJump(1)} />
          </>
        )}
        <select aria-label="Search in" value={searchScope} onChange={(e) => setSearch(searchText, e.target.value as SearchScope)}>
          <option value="message">Message</option>
          <option value="author">Author</option>
          <option value="hash">Hash</option>
          <option value="file">Changed file</option>
        </select>
      </div>

      <div className="group">
        <IconButton icon="commit" label="Commit" onClick={() => selectCommit(UNCOMMITTED)}>
          {!!status?.changes && <span className="count">{status.changes}</span>}
        </IconButton>
        {hasRemote && (
          <>
            <IconButton icon="fetch" label="Fetch from All Remotes (right-click for options)" onClick={() => post({ type: 'fetch' })} onContextMenu={(e) => showMenu(e, remoteMenu())} />
            <IconButton icon="pull" label="Pull (right-click for options)" onClick={() => post({ type: 'pull' })} onContextMenu={(e) => showMenu(e, remoteMenu())}>
              {!!current?.behind && <span className="count">{current.behind}</span>}
            </IconButton>
            <IconButton icon="push" label="Push (right-click for options)" onClick={() => post({ type: 'push' })} onContextMenu={(e) => showMenu(e, remoteMenu())}>
              {!!current?.ahead && <span className="count">{current.ahead}</span>}
            </IconButton>
          </>
        )}
        {undo && <IconButton icon="undo" label={`Undo: ${undo}`} onClick={() => post({ type: 'undo' })} />}
        <IconButton icon="refresh" label="Refresh (Ctrl/Cmd+R)" onClick={refresh} />
        <IconButton icon="more" label="More Actions" onClick={(e) => showMenu(e, viewMenu(props.onFitWidth))} />
      </div>
    </header>
  );
});

export function columnMenu(): MenuItem[] {
  const { ui } = useGraphStore.getState();
  return ([['date', 'Date'], ['author', 'Author'], ['hash', 'Commit']] as const).map(([id, name]) => ({
    label: `${name} Column`,
    checked: ui.columns[id].visible,
    action: () =>
      updateUi({ columns: { ...ui.columns, [id]: { ...ui.columns[id], visible: !ui.columns[id].visible } } }),
  }));
}

/** Fetch, pull and push with a dialog for their options. */
function remoteMenu(): MenuItem[] {
  const { repoState } = useGraphStore.getState();
  const branch = repoState?.status.branch;
  if (!repoState?.remotes.length) return [];
  return [
    { label: 'Fetch…', action: () => post({ type: 'fetchWithOptions' }) },
    ...(branch
      ? [
          { label: 'Pull…', action: () => post({ type: 'pullWithOptions' }) },
          { label: 'Push…', action: () => post({ type: 'pushBranch', payload: { name: branch } }) },
        ]
      : []),
  ];
}

function viewMenu(onFitWidth: () => void): MenuItem[] {
  const { ui, zoom, repoState } = useGraphStore.getState();
  const remoteItems = remoteMenu();
  return [
    ...(remoteItems.length ? [...remoteItems, 'separator' as const] : []),
    ...(repoState?.status.changes
      ? [
          { label: 'Stash Changes…', action: () => post({ type: 'stashChanges' as const }) },
          { label: 'Delete Untracked Files…', danger: true, action: () => post({ type: 'cleanUntracked' as const }) },
          'separator' as const,
        ]
      : []),
    ...columnMenu(),
    'separator',
    { label: 'Details on the Right', checked: ui.detailsLocation === 'right', action: () => updateUi({ detailsLocation: 'right' }) },
    { label: 'Details at the Bottom', checked: ui.detailsLocation === 'bottom', action: () => updateUi({ detailsLocation: 'bottom' }) },
    'separator',
    { label: 'Zoom In', action: () => setZoom(zoom + 0.1) },
    { label: 'Zoom Out', action: () => setZoom(zoom - 0.1) },
    { label: `Reset Zoom (${Math.round(zoom * 100)}%)`, action: () => setZoom(1) },
    { label: 'Fit All Branches', action: onFitWidth },
    'separator',
    { label: 'Manage Remotes…', action: () => post({ type: 'manageRemotes' }) },
    { label: 'Settings', action: () => post({ type: 'openSettings' }) },
  ];
}
