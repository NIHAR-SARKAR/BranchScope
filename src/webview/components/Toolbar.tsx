import { forwardRef } from 'react';
import { UNCOMMITTED } from '../../shared/messages';
import { closeFileHistory, getSearchError, goToVisited, isLimited, post, refresh, scrollToCommit, selectCommit, setCollapse, setTip, setZoom, showInGraph, updateSearch, updateUi } from '../controller';
import { Icon, IconButton } from '../icons';
import { useGraphStore } from '../store/graphStore';
import type { SearchScope } from '../../shared/search';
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
  const searchRegex = useGraphStore((s) => s.searchRegex);
  const searchAll = useGraphStore((s) => s.searchAll);
  const showFilter = useGraphStore((s) => s.showFilter);
  const hasFilter = useGraphStore((s) => Object.values(s.filter).some(Boolean));
  const isCollapsed = useGraphStore((s) => s.ui.collapse);
  const hasMore = useGraphStore((s) => s.hasMore);
  const head = status?.head;
  const isListed = searchAll || searchScope === 'code';
  const searchError = getSearchError();

  const onEnter = (isBackwards: boolean) => {
    // A pasted hash can be of a commit that is not loaded yet.
    const text = searchText.trim();
    if (!matchCount && /^[0-9a-f]{7,64}$/i.test(text) && (searchScope === 'all' || searchScope === 'hash')) post({ type: 'goToCommit', payload: { text } });
    else onJump(isBackwards ? -1 : 1);
  };

  return (
    <header className="toolbar">
      <h1 className="hidden-text">Commit graph</h1>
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
          <button className="pill" title="Go to the checked-out commit" onClick={() => (isLimited() || fileHistoryPath ? showInGraph(head!) : scrollToCommit(head!))}>
            <Icon name={status.branch ? 'branch' : 'target'} size={13} />
            <span className="ellipsis">{status.branch ?? `Detached at ${status.head.slice(0, 7)}`}</span>
          </button>
        )}
        {fileHistoryPath && (
          <span className="pill static" title={`History of ${fileHistoryPath}`}>
            <Icon name={fileHistoryPath.endsWith('/') ? 'folder' : 'file'} size={13} />
            <span className="ellipsis">{fileHistoryPath.split('/').filter(Boolean).pop()}</span>
            <button className="icon-button" style={{ height: 18, padding: 0 }} title="Show the whole history" onClick={closeFileHistory}>
              <Icon name="close" size={12} />
            </button>
          </span>
        )}
      </div>

      <div className={`search ${searchError ? 'invalid' : ''}`} title={searchError}>
        <Icon name="search" size={14} />
        <input
          ref={searchRef}
          type="text"
          aria-label="Search commits"
          placeholder={searchScope === 'code' ? 'Search in changed lines' : searchRegex ? 'Regular expression' : 'Search commits: words, "exact words", -without'}
          aria-invalid={!!searchError}
          value={searchText}
          onChange={(e) => updateSearch({ searchText: e.target.value })}
          onKeyDown={(e) => {
            if (e.key === 'Enter') onEnter(e.shiftKey);
            if (e.key === 'Escape') {
              e.stopPropagation();
              updateSearch({ searchText: '' });
              e.currentTarget.blur();
            }
          }}
        />
        {matchCount !== null && (
          <>
            <span role="status" className="muted" style={{ fontSize: 11, whiteSpace: 'nowrap' }} title={isListed ? 'In the whole history' : 'Among the commits loaded so far'}>
              {matchCount}
              {isListed && hasMore ? '+' : ''} found
            </span>
            <IconButton icon="up" label="Previous Match (Shift+Enter)" disabled={!matchCount} onClick={() => onJump(-1)} />
            <IconButton icon="down" label="Next Match (Enter)" disabled={!matchCount} onClick={() => onJump(1)} />
          </>
        )}
        <button
          type="button"
          className={`icon-button regex ${searchRegex ? 'active' : ''}`}
          title="Use a Regular Expression"
          aria-label="Use a Regular Expression"
          aria-pressed={searchRegex}
          onClick={() => updateSearch({ searchRegex: !searchRegex })}
        >
          .*
        </button>
        <IconButton
          icon="history"
          label={searchScope === 'code' ? 'Code is always searched in the whole history' : 'Search the Whole History and Show Only Matches'}
          active={isListed}
          disabled={searchScope === 'code'}
          onClick={() => updateSearch({ searchAll: !searchAll })}
        />
        <select aria-label="Search in" value={searchScope} onChange={(e) => updateSearch({ searchScope: e.target.value as SearchScope })}>
          <option value="all">Everything</option>
          <option value="message">Message</option>
          <option value="author">Author</option>
          <option value="hash">Hash</option>
          <option value="file">Changed file</option>
          <option value="code">Changed code</option>
        </select>
      </div>

      <div className="group">
        <IconButton icon="filter" label="Filter Commits" active={showFilter || hasFilter} onClick={() => useGraphStore.setState({ showFilter: !showFilter })} />
        <IconButton
          icon="collapse"
          label={isCollapsed ? 'Show All Commits' : 'Collapse Commits between Branches and Labels'}
          active={isCollapsed}
          onClick={() => setCollapse(!isCollapsed)}
        />
        <IconButton icon="commit" label={status?.changes ? `Commit, ${status.changes} changed` : 'Commit'} onClick={() => selectCommit(UNCOMMITTED)}>
          {!!status?.changes && <span className="count">{status.changes}</span>}
        </IconButton>
        {hasRemote && (
          <>
            <IconButton icon="fetch" label="Fetch from All Remotes, right-click for options" onClick={() => post({ type: 'fetch' })} onContextMenu={(e) => showMenu(e, remoteMenu())} />
            <IconButton icon="pull" label={`Pull${current?.behind ? `, ${current.behind} new` : ''}, right-click for options`} onClick={() => post({ type: 'pull' })} onContextMenu={(e) => showMenu(e, remoteMenu())}>
              {!!current?.behind && <span className="count">{current.behind}</span>}
            </IconButton>
            <IconButton icon="push" label={`Push${current?.ahead ? `, ${current.ahead} new` : ''}, right-click for options`} onClick={() => post({ type: 'push' })} onContextMenu={(e) => showMenu(e, remoteMenu())}>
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
    {
      label: 'Go To',
      items: [
        { label: 'Commit… (Ctrl/Cmd+G)', action: () => post({ type: 'goToCommit', payload: {} }) },
        { label: 'Previously Viewed Commit (Alt+Left)', action: () => goToVisited(-1) },
        { label: 'Next Viewed Commit (Alt+Right)', action: () => goToVisited(1) },
      ],
    },
    { label: 'Earlier Positions of HEAD (Reflog)', action: () => post({ type: 'requestReflog', payload: { ref: 'HEAD' } }) },
    { label: 'Apply Patch…', action: () => post({ type: 'applyPatch' }) },
    'separator',
    {
      label: 'Layout',
      items: [
        ...columnMenu(),
        'separator',
    { label: 'Details on the Right', checked: ui.detailsLocation === 'right', action: () => updateUi({ detailsLocation: 'right' }) },
    { label: 'Details at the Bottom', checked: ui.detailsLocation === 'bottom', action: () => updateUi({ detailsLocation: 'bottom' }) },
      ],
    },
    { label: 'Zoom In', action: () => setZoom(zoom + 0.1) },
    { label: 'Zoom Out', action: () => setZoom(zoom - 0.1) },
    { label: `Reset Zoom (${Math.round(zoom * 100)}%)`, action: () => setZoom(1) },
    { label: 'Fit All Branches', action: onFitWidth },
    'separator',
    { label: 'Manage Remotes…', action: () => post({ type: 'manageRemotes' }) },
    { label: 'Show Tips', action: () => setTip(0) },
    { label: 'Settings', action: () => post({ type: 'openSettings' }) },
  ];
}
