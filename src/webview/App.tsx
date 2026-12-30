import * as React from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ContextMenu } from './components/ContextMenu';
import { DialogView } from './components/DialogView';
import { BisectBanner } from './components/BisectBanner';
import { DetailsPanel } from './components/DetailsPanel';
import { FilterBar } from './components/FilterBar';
import { BASE_LANE_WIDTH, GraphCanvas, MAX_GRAPH_WIDTH } from './components/GraphCanvas';
import { OperationBanner } from './components/OperationBanner';
import { RebaseEditor } from './components/RebaseEditor';
import { ReflogView } from './components/ReflogView';
import { Sidebar } from './components/Sidebar';
import { Tips } from './components/Tips';
import { Toolbar } from './components/Toolbar';
import { createMatcher } from '../shared/search';
import { getSearchError, revealCommit, setZoom } from './controller';
import { useShortcuts } from './hooks/useShortcuts';
import { useWindowWidth } from './hooks/useWindowWidth';
import { useGraphStore } from './store/graphStore';
import { css } from './styles';
import { paletteColor } from './utils/colorManager';
import { collapsedNodes } from './utils/collapse';
import { adjacentNodes, computeGraph, linearNodes } from './utils/graphLayout';

/** Below this width the details always go to the bottom. */
const MIN_WIDTH_FOR_SIDE_DETAILS = 760;

export const App: React.FC = () => {
  const shown = useGraphStore((s) => s.shown);
  const { rows } = shown;
  const limit = useGraphStore((s) => s.limit);
  const showFilter = useGraphStore((s) => s.showFilter);
  const hasReflog = useGraphStore((s) => !!s.reflog);
  const error = useGraphStore((s) => s.error);
  const isRebasing = useGraphStore((s) => !!s.rebase);
  const isFileHistory = useGraphStore((s) => !!s.fileHistoryPath);
  const searchText = useGraphStore((s) => s.searchText);
  const searchScope = useGraphStore((s) => s.searchScope);
  const searchRegex = useGraphStore((s) => s.searchRegex);
  const isListed = useGraphStore((s) => s.searchAll || s.searchScope === 'code');
  const isOutdated = useGraphStore((s) => s.isOutdated);
  const fileMatches = useGraphStore((s) => s.fileMatches);
  const graphColors = useGraphStore((s) => s.settings.graphColors);
  const preferredLocation = useGraphStore((s) => s.ui.detailsLocation);
  const location = useWindowWidth() < MIN_WIDTH_FOR_SIDE_DETAILS ? 'bottom' : preferredLocation;

  const [showSidebar, setShowSidebar] = useState(false);
  const [panX, setPanX] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  useShortcuts(useCallback(() => searchRef.current?.select(), []));

  const graph = useMemo(() => computeGraph(isFileHistory ? linearNodes(rows) : limit === 'list' ? adjacentNodes(rows) : collapsedNodes(shown)), [rows, shown, limit, isFileHistory]);
  const colors = useMemo(
    () => new Map(rows.map((row, i) => [row.hash, paletteColor(graph.points[i].color)])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, graph, graphColors]
  );

  /** What to highlight. When the graph is limited to the matches, all of it is one. */
  const matches = useMemo(() => {
    const text = searchText.trim();
    if (!text || isListed) return null;
    // The extension answers file searches; wait for the answer to this one.
    if (searchScope === 'file') return fileMatches?.text === text ? fileMatches.hashes : null;
    const isMatch = getSearchError() ? undefined : createMatcher(text, searchScope, searchRegex);
    return isMatch ? new Set(rows.filter(isMatch).map((r) => r.hash)) : null;
  }, [rows, searchText, searchScope, searchRegex, isListed, fileMatches]);
  const matching = useMemo(
    () => (matches ? rows.filter((r) => matches.has(r.hash)) : isListed && limit && !isOutdated && searchText.trim() ? rows : null),
    [rows, matches, isListed, limit, isOutdated, searchText]
  );

  const jump = (direction: 1 | -1) => {
    if (!matching?.length) return;
    const { selectedHash } = useGraphStore.getState();
    const current = matching.findIndex((r) => r.hash === selectedHash);
    const next = current === -1 ? (direction === 1 ? 0 : -1) : current + direction;
    revealCommit(matching[(next + matching.length) % matching.length].hash);
  };

  return (
    <div className="app">
      <style>{css}</style>
      <Toolbar
        ref={searchRef}
        isSidebarOpen={showSidebar}
        onToggleSidebar={() => setShowSidebar(!showSidebar)}
        onFitWidth={() => {
          // Shrink until every lane fits, but never enlarge.
          setZoom(Math.min(1, (MAX_GRAPH_WIDTH - 8) / (Math.max(1, graph.laneCount) * BASE_LANE_WIDTH)));
          setPanX(0);
        }}
        matchCount={matching?.length ?? null}
        onJump={jump}
      />
      {showFilter && <FilterBar />}
      <OperationBanner />
      <BisectBanner />
      {error && (
        <div role="alert" className="banner error">
          {error}
        </div>
      )}
      <div className={`main ${location}`}>
        <main className="center">
          {showSidebar && <Sidebar colors={colors} />}
          {isRebasing ? <RebaseEditor /> : hasReflog ? <ReflogView /> : <GraphCanvas graph={graph} matches={matches} panX={panX} onPanX={setPanX} />}
          {!isRebasing && !hasReflog && <Tips onTrySearch={() => searchRef.current?.focus()} />}
        </main>
        <DetailsPanel location={location} />
      </div>
      <ContextMenu />
      <DialogView />
    </div>
  );
};
