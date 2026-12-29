import * as React from 'react';
import { useCallback, useMemo, useRef, useState } from 'react';
import { ContextMenu } from './components/ContextMenu';
import { DialogView } from './components/DialogView';
import { DetailsPanel } from './components/DetailsPanel';
import { BASE_LANE_WIDTH, GraphCanvas, MAX_GRAPH_WIDTH } from './components/GraphCanvas';
import { OperationBanner } from './components/OperationBanner';
import { RebaseEditor } from './components/RebaseEditor';
import { Sidebar } from './components/Sidebar';
import { Toolbar } from './components/Toolbar';
import { revealCommit, setZoom } from './controller';
import { useShortcuts } from './hooks/useShortcuts';
import { useWindowWidth } from './hooks/useWindowWidth';
import { useGraphStore } from './store/graphStore';
import { css } from './styles';
import { paletteColor } from './utils/colorManager';
import { computeGraph, linearNodes } from './utils/graphLayout';
import { searchCommits } from './utils/search';

/** Below this width the details always go to the bottom. */
const MIN_WIDTH_FOR_SIDE_DETAILS = 760;

export const App: React.FC = () => {
  const rows = useGraphStore((s) => s.rows);
  const error = useGraphStore((s) => s.error);
  const isRebasing = useGraphStore((s) => !!s.rebase);
  const isFileHistory = useGraphStore((s) => !!s.fileHistoryPath);
  const searchText = useGraphStore((s) => s.searchText);
  const searchScope = useGraphStore((s) => s.searchScope);
  const fileMatches = useGraphStore((s) => s.fileMatches);
  const graphColors = useGraphStore((s) => s.settings.graphColors);
  const preferredLocation = useGraphStore((s) => s.ui.detailsLocation);
  const location = useWindowWidth() < MIN_WIDTH_FOR_SIDE_DETAILS ? 'bottom' : preferredLocation;

  const [showSidebar, setShowSidebar] = useState(false);
  const [panX, setPanX] = useState(0);
  const searchRef = useRef<HTMLInputElement>(null);
  useShortcuts(useCallback(() => searchRef.current?.select(), []));

  const graph = useMemo(() => computeGraph(isFileHistory ? linearNodes(rows) : rows), [rows, isFileHistory]);
  const colors = useMemo(
    () => new Map(rows.map((row, i) => [row.hash, paletteColor(graph.points[i].color)])),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [rows, graph, graphColors]
  );

  const matches = useMemo(
    () => searchCommits(rows, searchText, searchScope, fileMatches),
    [rows, searchText, searchScope, fileMatches]
  );
  const matching = useMemo(() => (matches ? rows.filter((r) => matches.has(r.hash)) : null), [rows, matches]);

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
      <OperationBanner />
      {error && (
        <div role="alert" className="banner error">
          {error}
        </div>
      )}
      <div className={`main ${location}`}>
        <div className="center">
          {showSidebar && <Sidebar colors={colors} />}
          {isRebasing ? <RebaseEditor /> : <GraphCanvas graph={graph} matches={matches} panX={panX} onPanX={setPanX} />}
        </div>
        <DetailsPanel location={location} />
      </div>
      <ContextMenu />
      <DialogView />
    </div>
  );
};
