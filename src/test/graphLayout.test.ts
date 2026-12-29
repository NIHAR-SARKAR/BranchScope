import { describe, expect, it } from 'vitest';
import { computeGraph, linearNodes, type GraphNode } from '../webview/utils/graphLayout';

const node = (hash: string, ...parents: string[]): GraphNode => ({ hash, parents });

describe('graph layout', () => {
  it('keeps linear history in one lane and colour', () => {
    const { points, laneCount } = computeGraph([node('c', 'b'), node('b', 'a'), node('a')]);
    expect(points).toEqual([{ lane: 0, color: 0 }, { lane: 0, color: 0 }, { lane: 0, color: 0 }]);
    expect(laneCount).toBe(1);
  });

  it('puts a merged branch in the next lane and joins it at the fork', () => {
    const { points, segments, laneCount } = computeGraph([
      node('merge', 'main', 'feat'),
      node('feat', 'base'),
      node('main', 'base'),
      node('base'),
    ]);
    expect(points.map((p) => p.lane)).toEqual([0, 1, 0, 0]);
    expect(laneCount).toBe(2);
    expect(segments[0].map((s) => [s.fromLane, s.toLane])).toEqual([[0, 0], [0, 1]]);
    expect(segments[2].map((s) => [s.fromLane, s.toLane]).sort()).toEqual([[0, 0], [1, 0]]);
    expect(segments[3]).toEqual([]);
  });

  it('draws long lines in every row they cross', () => {
    const chain = Array.from({ length: 50 }, (_, i) => node(`m${i}`, i < 49 ? `m${i + 1}` : 'base'));
    const { segments } = computeGraph([node('tip', 'base'), ...chain, node('base')]);
    for (let row = 1; row < 50; row++) expect(segments[row]).toHaveLength(2);
  });

  it('does not move or recolour rows when more history is loaded', () => {
    const nodes: GraphNode[] = [];
    for (let i = 0; i < 300; i++) {
      const parents = [i + 1 + (i % 3), ...(i % 7 === 0 ? [i + 5] : [])].filter((p) => p < 300);
      nodes.push(node(String(i), ...new Set(parents.map(String))));
    }
    const all = computeGraph(nodes);
    const page = computeGraph(nodes.slice(0, 100));
    expect(page.points).toEqual(all.points.slice(0, 100));
    expect(page.segments.slice(0, 99)).toEqual(all.segments.slice(0, 99));
  });

  it('connects every commit to each of its parents', () => {
    const nodes = [node('a', 'c', 'd', 'e'), node('b', 'd'), node('c', 'e'), node('d', 'e'), node('e')];
    const { points, segments } = computeGraph(nodes);
    nodes.forEach((n, row) => {
      for (const parent of n.parents) {
        const target = nodes.findIndex((p) => p.hash === parent);
        let lanes = new Set([points[row].lane]);
        for (let r = row; r < target; r++) {
          lanes = new Set(segments[r].filter((s) => lanes.has(s.fromLane)).map((s) => s.toLane));
        }
        expect(lanes.has(points[target].lane)).toBe(true);
      }
    });
  });

  it('links file history as a single line', () => {
    expect(computeGraph(linearNodes([node('c'), node('a')])).points.map((p) => p.lane)).toEqual([0, 0]);
  });
});
