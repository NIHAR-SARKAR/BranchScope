import type { GraphStyle } from '../../shared/messages';
import { paletteColor } from './colorManager';
import type { GraphLayout } from './graphLayout';
import { resolveThemeColor } from './themeColors';

export type RowKind = 'commit' | 'merge' | 'stash' | 'uncommitted' | 'run';

export interface DrawOptions {
  /** Canvas size in CSS pixels. */
  width: number;
  height: number;
  rowHeight: number;
  laneWidth: number;
  dotRadius: number;
  scrollTop: number;
  panX: number;
  graphStyle: GraphStyle;
  selectedRow: number;
  hoveredRow: number;
  kindOf: (row: number) => RowKind;
}

const UNCOMMITTED_COLOR = '#808080';

/** Draws the visible part of the graph. The canvas covers the viewport, not the whole history. */
export function drawGraph(ctx: CanvasRenderingContext2D, graph: GraphLayout, options: DrawOptions): void {
  const { width, height, rowHeight, laneWidth, dotRadius, scrollTop, panX } = options;
  const x = (lane: number) => (lane + 0.5) * laneWidth + panX;
  const y = (row: number) => (row + 0.5) * rowHeight - scrollTop;
  const first = Math.max(0, Math.floor(scrollTop / rowHeight) - 1);
  const last = Math.min(graph.points.length - 1, Math.ceil((scrollTop + height) / rowHeight));

  ctx.clearRect(0, 0, width, height);
  ctx.lineCap = 'round';

  for (let row = first; row <= last; row++) {
    const dashed = options.kindOf(row) === 'uncommitted';
    for (const segment of graph.segments[row]) {
      ctx.setLineDash(dashed ? [2, 4] : []);
      ctx.strokeStyle = dashed ? UNCOMMITTED_COLOR : paletteColor(segment.color);
      ctx.lineWidth = 2;
      ctx.beginPath();
      drawLine(ctx, x(segment.fromLane), y(row), x(segment.toLane), y(row + 1), options.graphStyle);
      ctx.stroke();
    }
  }
  ctx.setLineDash([]);

  const background = resolveThemeColor('--vscode-editor-background');
  for (let row = first; row <= last; row++) {
    const { lane, color } = graph.points[row];
    const kind = options.kindOf(row);
    const stroke = kind === 'uncommitted' ? UNCOMMITTED_COLOR : paletteColor(color);

    if (row === options.selectedRow || row === options.hoveredRow) {
      ctx.globalAlpha = row === options.selectedRow ? 0.4 : 0.22;
      ctx.fillStyle = stroke;
      ctx.beginPath();
      ctx.arc(x(lane), y(row), dotRadius * 2, 0, Math.PI * 2);
      ctx.fill();
      ctx.globalAlpha = 1;
    }

    if (kind === 'run') {
      // Three small dots on the line stand for the commits that are not shown.
      ctx.fillStyle = background;
      ctx.fillRect(x(lane) - 2, y(row) - dotRadius * 1.8, 4, dotRadius * 3.6);
      ctx.fillStyle = stroke;
      for (const offset of [-1.2, 0, 1.2]) {
        ctx.beginPath();
        ctx.arc(x(lane), y(row) + offset * dotRadius, dotRadius * 0.4, 0, Math.PI * 2);
        ctx.fill();
      }
      continue;
    }

    ctx.beginPath();
    if (kind === 'stash') {
      ctx.rect(x(lane) - dotRadius, y(row) - dotRadius, dotRadius * 2, dotRadius * 2);
    } else {
      ctx.arc(x(lane), y(row), dotRadius, 0, Math.PI * 2);
    }
    ctx.fillStyle = kind === 'commit' ? stroke : background;
    ctx.fill();
    ctx.strokeStyle = stroke;
    ctx.lineWidth = 2;
    ctx.stroke();
  }
}

function drawLine(
  ctx: CanvasRenderingContext2D,
  fromX: number,
  fromY: number,
  toX: number,
  toY: number,
  style: GraphStyle
): void {
  const midY = (fromY + toY) / 2;
  ctx.moveTo(fromX, fromY);
  if (style === 'angular' && fromX !== toX) {
    ctx.lineTo(fromX, midY);
    ctx.lineTo(toX, midY);
    ctx.lineTo(toX, toY);
  } else if (style === 'bezier' && fromX !== toX) {
    ctx.bezierCurveTo(fromX, midY, toX, midY, toX, toY);
  } else {
    ctx.lineTo(toX, toY);
  }
}
