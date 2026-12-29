import { UNCOMMITTED, type GitCommit } from '../../shared/messages';
import type { GraphNode } from './graphLayout';

export interface CollapsedRows {
  rows: GitCommit[];
  /** The row that stands for each commit that is not shown. */
  runOf: Map<string, string>;
}

/**
 * Replaces commits that follow each other without anything to see (no branch, merge or label)
 * by one row each, except for those in `keep`. Rows only depend on the ones above, so loading more history does not move them.
 */
export function collapseRuns(rows: GitCommit[], keep: Set<string>): CollapsedRows {
  const children = new Map<string, number>();
  for (const row of rows) {
    // A stash or the uncommitted changes are shown right above their commit.
    const weight = row.stash || row.hash === UNCOMMITTED ? 2 : 1;
    for (const parent of row.parents) children.set(parent, (children.get(parent) ?? 0) + weight);
  }
  const isPlain = (row: GitCommit) =>
    !row.stash && row.hash !== UNCOMMITTED && row.parents.length === 1 && row.refs.length === 0 && children.get(row.hash) === 1 && !keep.has(row.hash);

  const runs = new Map<string, GitCommit[]>();
  /** Runs by the commit that would continue them. */
  const open = new Map<string, GitCommit[]>();
  for (const row of rows) {
    if (!isPlain(row)) continue;
    let run = open.get(row.hash);
    if (run) run.push(row);
    else runs.set(row.hash, (run = [row]));
    open.set(row.parents[0], run);
  }

  const runOf = new Map<string, string>();
  const result = new Map<string, GitCommit>();
  for (const [first, run] of runs) {
    if (run.length < 2) continue;
    const hash = `run:${first}`;
    for (const row of run) runOf.set(row.hash, hash);
    result.set(first, {
      ...run[0],
      hash,
      shortHash: '',
      parents: run[run.length - 1].parents,
      message: `${run.length} commits`,
      author: '',
      email: '',
      run: run.map((r) => r.hash),
    });
  }
  if (runOf.size === 0) return { rows, runOf };
  return { rows: rows.flatMap((row) => (runOf.has(row.hash) ? (result.get(row.hash) ?? []) : row)), runOf };
}

/** Links shown rows to each other, across the commits that are not shown. */
export function collapsedNodes({ rows, runOf }: CollapsedRows): GraphNode[] {
  if (runOf.size === 0) return rows;
  return rows.map((row) => ({ hash: row.hash, parents: row.parents.map((p) => runOf.get(p) ?? p) }));
}
