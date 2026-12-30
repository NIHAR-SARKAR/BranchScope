import * as React from 'react';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { UNCOMMITTED, type ColumnId, type GitCommit } from '../../shared/messages';
import { loadMore, selectAdjacent, setZoom, updateUi } from '../controller';
import { useThemeVersion } from '../hooks/useThemeVersion';
import { useVirtualScroll } from '../hooks/useVirtualScroll';
import { useGraphStore } from '../store/graphStore';
import { paletteColor } from '../utils/colorManager';
import { drawGraph, type RowKind } from '../utils/drawGraph';
import type { GraphLayout } from '../utils/graphLayout';
import { findAncestors } from '../utils/rows';
import { CommitRow, rowId, type BisectMark } from './CommitRow';
import { isFromKeyboard, showMenu } from './ContextMenu';
import { HoverCard } from './HoverCard';
import { Resizer } from './Resizer';
import { useRichText } from './RichText';
import { rowMenu } from './menus';
import { columnMenu } from './Toolbar';

interface GraphCanvasProps {
  graph: GraphLayout;
  /** Hashes matching the search, or null when not searching. */
  matches: Set<string> | null;
  panX: number;
  onPanX: (x: number) => void;
}

export const BASE_LANE_WIDTH = 18;
/** Wider graphs are panned instead of squeezing out the commit messages. */
export const MAX_GRAPH_WIDTH = 360;
const BASE_ROW_HEIGHT = 30;
const BASE_DOT_RADIUS = 4.5;
const MIN_GRAPH_WIDTH = 60;
const OVERSCAN_ROWS = 10;
const LOAD_AHEAD_ROWS = 100;
const HOVER_DELAY_MS = 400;
/** Columns that would leave less than this are not shown. */
const MIN_MESSAGE_WIDTH = 260;

function kindOf(row: GitCommit | undefined): RowKind {
  if (row?.hash === UNCOMMITTED) return 'uncommitted';
  if (row?.stash) return 'stash';
  if (row?.run) return 'run';
  return row && row.parents.length > 1 ? 'merge' : 'commit';
}

export const GraphCanvas: React.FC<GraphCanvasProps> = ({ graph, matches, panX, onPanX }) => {
  const { rows } = useGraphStore((s) => s.shown);
  const hasMore = useGraphStore((s) => s.hasMore);
  const loading = useGraphStore((s) => s.loading);
  const settings = useGraphStore((s) => s.settings);
  const columns = useGraphStore((s) => s.ui.columns);
  const selectedHash = useGraphStore((s) => s.selectedHash);
  const comparison = useGraphStore((s) => s.comparison);
  const selection = useGraphStore((s) => s.selection);
  const showRemotes = useGraphStore((s) => s.showRemotes);
  const hiddenRefs = useGraphStore((s) => s.hiddenRefs);
  const zoom = useGraphStore((s) => s.zoom);
  const status = useGraphStore((s) => s.repoState?.status);
  const isFiltered = useGraphStore((s) => !!s.limit);
  const scrollTarget = useGraphStore((s) => s.scrollTarget);
  const renderText = useRichText();

  const canvasRef = useRef<HTMLCanvasElement>(null);
  const panStart = useRef<{ x: number; panX: number } | null>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [hoveredRow, setHoveredRow] = useState(-1);
  const [card, setCard] = useState<{ row: GitCommit; x: number; y: number } | null>(null);
  const hoverTimer = useRef<ReturnType<typeof setTimeout>>();
  const themeVersion = useThemeVersion();
  const { containerRef, scrollTop, viewportHeight, viewportWidth, update } = useVirtualScroll();

  const rowHeight = BASE_ROW_HEIGHT * zoom;
  const laneWidth = BASE_LANE_WIDTH * zoom;
  const fullGraphWidth = graph.laneCount * laneWidth + 8;
  const graphWidth = Math.round(Math.max(MIN_GRAPH_WIDTH, Math.min(MAX_GRAPH_WIDTH, fullGraphWidth)));
  const clampedPanX = Math.min(0, Math.max(graphWidth - fullGraphWidth, panX));

  // In a narrow panel, give up the other columns before the commit messages.
  const messageWidth = viewportWidth - graphWidth;
  let rest = messageWidth;
  const fits = ({ visible, width }: { visible: boolean; width: number }) => {
    if (!visible || rest - width < MIN_MESSAGE_WIDTH) return false;
    rest -= width;
    return true;
  };
  const showDate = fits(columns.date);
  const showHash = fits(columns.hash);
  const showAuthor = fits(columns.author);
  const gridTemplateColumns = [
    `${graphWidth}px`,
    'minmax(0, 1fr)',
    showDate && `${columns.date.width}px`,
    showAuthor && `${columns.author.width}px`,
    showHash && `${columns.hash.width}px`,
  ]
    .filter(Boolean)
    .join(' ');

  const selectedRow = useMemo(
    () => (selectedHash ? rows.findIndex((r) => r.hash === selectedHash) : -1),
    [rows, selectedHash]
  );
  const selected = useMemo(() => new Set(selection), [selection]);
  const reachable = useMemo(
    () => (settings.muteUnreachableCommits && status?.head ? findAncestors(rows, status.head) : null),
    [settings.muteUnreachableCommits, status?.head, rows]
  );

  const draw = useCallback(
    (top: number) => {
      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      if (!canvas || !ctx || !viewportHeight) return;
      const dpr = window.devicePixelRatio || 1;
      const width = Math.round(graphWidth * dpr);
      const height = Math.round(viewportHeight * dpr);
      // Resizing clears the canvas, so it is done only when needed and always followed by drawing.
      if (canvas.width !== width) canvas.width = width;
      if (canvas.height !== height) canvas.height = height;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      drawGraph(ctx, graph, {
        width: graphWidth,
        height: viewportHeight,
        rowHeight,
        laneWidth,
        dotRadius: BASE_DOT_RADIUS * zoom,
        scrollTop: top,
        panX: clampedPanX,
        graphStyle: settings.graphStyle,
        selectedRow,
        hoveredRow,
        kindOf: (row) => kindOf(rows[row]),
      });
    },
    [graph, graphWidth, viewportHeight, rowHeight, laneWidth, zoom, clampedPanX, settings.graphStyle, selectedRow, hoveredRow, rows]
  );

  useLayoutEffect(() => {
    draw(scrollTop);
  }, [draw, scrollTop, themeVersion]);

  // Keep the same commits in view when zooming.
  const previousRowHeight = useRef(rowHeight);
  useLayoutEffect(() => {
    const el = containerRef.current;
    if (el && previousRowHeight.current !== rowHeight) {
      el.scrollTop *= rowHeight / previousRowHeight.current;
      previousRowHeight.current = rowHeight;
    }
    update();
  }, [rowHeight, rows.length, containerRef, update]);

  useEffect(() => {
    const el = containerRef.current;
    const index = scrollTarget ? rows.findIndex((r) => r.hash === scrollTarget.hash) : -1;
    if (!el || index === -1) return;
    const top = index * rowHeight;
    if (top < el.scrollTop || top + rowHeight > el.scrollTop + el.clientHeight) {
      el.scrollTop = top - el.clientHeight / 2;
    }
    // Only a new target should scroll, not newly loaded commits.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [scrollTarget]);

  const firstRow = Math.max(0, Math.floor(scrollTop / rowHeight) - OVERSCAN_ROWS);
  const lastRow = Math.min(rows.length, Math.ceil((scrollTop + viewportHeight) / rowHeight) + OVERSCAN_ROWS);
  const showLoadMore = hasMore && !settings.loadMoreAutomatically;

  useEffect(() => {
    if (settings.loadMoreAutomatically && hasMore && !loading && viewportHeight > 0 && lastRow >= rows.length - LOAD_AHEAD_ROWS) {
      loadMore();
    }
  }, [settings.loadMoreAutomatically, hasMore, loading, viewportHeight, lastRow, rows.length]);

  // React registers wheel listeners as passive, which cannot prevent scrolling while zooming.
  useEffect(() => {
    const el = containerRef.current;
    if (!el) return;
    const onWheel = (e: WheelEvent) => {
      if (!e.ctrlKey && !e.metaKey) return;
      e.preventDefault();
      setZoom(useGraphStore.getState().zoom + (e.deltaY > 0 ? -0.1 : 0.1));
    };
    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [containerRef]);

  const hideCard = useCallback(() => {
    clearTimeout(hoverTimer.current);
    setCard(null);
  }, []);
  useEffect(() => () => clearTimeout(hoverTimer.current), []);

  const handleHover = useCallback(
    (index: number, e: React.MouseEvent | null) => {
      hideCard();
      setHoveredRow(e ? index : -1);
      if (!e) return;
      const rect = e.currentTarget.getBoundingClientRect();
      const row = useGraphStore.getState().shown.rows[index];
      if (!row || row.run) return;
      const top = rect.top < window.innerHeight / 2 ? rect.bottom : rect.top;
      hoverTimer.current = setTimeout(() => setCard({ row, x: rect.right, y: top }), HOVER_DELAY_MS);
    },
    [hideCard]
  );

  const bisect = status?.bisect;
  const markOf = ({ hash }: GitCommit): BisectMark | undefined => {
    if (!bisect) return undefined;
    if (hash === bisect.bad) return 'bad';
    if (bisect.good.includes(hash)) return 'good';
    return bisect.skipped.includes(hash) ? 'skipped' : undefined;
  };

  const stateOf = (row: GitCommit): string => {
    const isMuted =
      (settings.muteMergeCommits && row.parents.length > 1) || (reachable && row.hash !== UNCOMMITTED && !reachable.has(row.hash));
    return [
      selected.has(row.hash) && 'selected',
      comparison && (row.hash === comparison.from || row.hash === comparison.to) && 'compared',
      matches && !matches.has(row.hash) && 'dimmed',
      isMuted && 'muted-row',
    ]
      .filter(Boolean)
      .join(' ');
  };

  const onListKey = (e: React.KeyboardEvent) => {
    if (e.ctrlKey || e.metaKey || e.altKey || e.shiftKey) return;
    const page = Math.max(1, Math.floor(viewportHeight / rowHeight) - 1);
    const steps: Record<string, number> = { PageUp: -page, PageDown: page, Home: -Infinity, End: Infinity };
    if (e.key === 'Enter') document.querySelector<HTMLElement>('.details')?.focus();
    else if (e.key in steps) selectAdjacent(steps[e.key]);
    // Nothing is selected yet. After that, the arrow keys work everywhere.
    else if (!selectedHash && (e.key === 'ArrowDown' || e.key === 'ArrowUp')) selectAdjacent(0);
    else return;
    e.preventDefault();
    e.stopPropagation();
  };

  const stopPanning = () => {
    panStart.current = null;
    setIsPanning(false);
  };

  const header = (id: ColumnId, name: string) => (
    <div>
      <Resizer
        className="column-resizer"
        axis="x"
        onStart={() => {
          const { width } = columns[id];
          return (distance) => {
            const current = useGraphStore.getState().ui.columns;
            const next = Math.round(Math.max(50, Math.min(400, width - distance)));
            updateUi({ columns: { ...current, [id]: { ...current[id], width: next } } });
          };
        }}
      />
      {name}
    </div>
  );

  return (
    <div className="graph">
      <div className="graph-header" style={{ gridTemplateColumns }} onContextMenu={(e) => showMenu(e, columnMenu())}>
        <div>Graph</div>
        <div>Description</div>
        {showDate && header('date', 'Date')}
        {showAuthor && header('author', 'Author')}
        {showHash && header('hash', 'Commit')}
      </div>
      <div className="viewport">
        {loading && <div className="progress" role="progressbar" aria-label="Loading commits" />}
        <div
          ref={containerRef}
          className="scroller"
          role="listbox"
          aria-label="Commits"
          aria-multiselectable
          aria-busy={loading}
          aria-activedescendant={selectedRow >= firstRow && selectedRow < lastRow ? rowId(selectedHash!) : undefined}
          tabIndex={0}
          onKeyDown={onListKey}
          onContextMenu={(e) => {
            const row = rows[selectedRow];
            // With the keyboard, the menu is for the selected row.
            if (row && isFromKeyboard(e)) showMenu(e, rowMenu(row), document.getElementById(rowId(row.hash)));
          }}
          data-testid="scroller"
          style={{ cursor: isPanning ? 'grabbing' : undefined }}
          onScroll={(e) => {
            // Draw right away so that the graph never lags behind the rows.
            draw(e.currentTarget.scrollTop);
            update();
            hideCard();
          }}
          onMouseDown={(e) => {
            if (e.button !== 1) return;
            e.preventDefault();
            panStart.current = { x: e.clientX, panX: clampedPanX };
            setIsPanning(true);
          }}
          onMouseMove={(e) => {
            if (panStart.current) onPanX(panStart.current.panX + e.clientX - panStart.current.x);
          }}
          onMouseUp={stopPanning}
          onMouseLeave={stopPanning}
        >
          <div style={{ position: 'relative', height: rows.length * rowHeight + (showLoadMore ? 44 : 0) }}>
            {rows.slice(firstRow, lastRow).map((row, i) => {
              const index = firstRow + i;
              return (
                <CommitRow
                  key={row.hash}
                  row={row}
                  index={index}
                  top={index * rowHeight}
                  height={rowHeight}
                  color={paletteColor(graph.points[index]?.color ?? 0)}
                  gridTemplateColumns={gridTemplateColumns}
                  showDate={showDate}
                  showAuthor={showAuthor}
                  showHash={showHash}
                  dateFormat={settings.dateFormat}
                  dateType={settings.dateType}
                  currentBranch={status?.branch}
                  isDetachedHead={!status?.branch && status?.head === row.hash}
                  showRemotes={showRemotes}
                  hiddenRefs={hiddenRefs}
                  mark={markOf(row)}
                  isSelected={selected.has(row.hash)}
                  rowCount={hasMore ? -1 : rows.length}
                  state={stateOf(row)}
                  renderText={renderText}
                  onHover={handleHover}
                />
              );
            })}
            {showLoadMore && (
              <button className="button load-more" style={{ top: rows.length * rowHeight + 9 }} disabled={loading} onClick={loadMore}>
                Load More Commits
              </button>
            )}
          </div>
        </div>
        {rows.length === 0 && <div className="empty" role="status">{loading ? 'Loading commits…' : isFiltered ? 'No commits match the filter' : 'No commits to show'}</div>}
        <canvas ref={canvasRef} aria-hidden style={{ width: graphWidth, height: viewportHeight }} />
      </div>
      {card && <HoverCard {...card} />}
    </div>
  );
};
