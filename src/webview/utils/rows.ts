import { UNCOMMITTED, type GitCommit, type GitStash, type RepoStatus } from '../../shared/messages';
import type { GraphNode } from './graphLayout';

interface RowSource {
  commits: GitCommit[];
  stashes: GitStash[];
  status?: RepoStatus;
  /** Only some commits are shown, so nothing else belongs between them. */
  isLimited: boolean;
  showStashes: boolean;
  showUncommitted: boolean;
}

/** Lists what the graph shows: commits, stashes above their base, and uncommitted changes on top. */
export function buildRows(source: RowSource): GitCommit[] {
  const { commits, status } = source;
  if (source.isLimited) return commits;

  const stashesByBase = new Map<string, GitStash[]>();
  if (source.showStashes) {
    for (const stash of source.stashes) {
      stashesByBase.set(stash.base, [...(stashesByBase.get(stash.base) ?? []), stash]);
    }
  }
  const rows = stashesByBase.size
    ? commits.flatMap((commit) => [...(stashesByBase.get(commit.hash) ?? []).map(stashRow), commit])
    : commits;

  if (!source.showUncommitted || !status?.changes) return rows;
  const isHeadLoaded = commits.some((c) => c.hash === status.head);
  const count = `${status.changes} file${status.changes === 1 ? '' : 's'}`;
  return [
    {
      hash: UNCOMMITTED,
      shortHash: '',
      parents: status.head && isHeadLoaded ? [status.head] : [],
      message: `Uncommitted changes (${count})`,
      author: '',
      email: '',
      date: '',
      commitDate: '',
      refs: [],
    },
    ...rows,
  ];
}

function stashRow(stash: GitStash): GitCommit {
  return {
    hash: stash.hash,
    shortHash: stash.name,
    parents: [stash.base],
    message: stash.message,
    author: '',
    email: '',
    date: stash.date,
    commitDate: stash.date,
    refs: [],
    stash,
  };
}

/** Commits reachable from `head` by following parents within `nodes`, which must list children first. */
export function findAncestors(nodes: GraphNode[], head: string): Set<string> {
  const reachable = new Set([head]);
  for (const node of nodes) {
    if (reachable.has(node.hash)) node.parents.forEach((p) => reachable.add(p));
  }
  return reachable;
}

/**
 * Finds the neighbouring row on the same line of history. `alternative` takes
 * the other branch where history forks or merges.
 */
export function findRelative(
  rows: GraphNode[],
  hash: string,
  direction: 'parent' | 'child',
  alternative: boolean
): string | undefined {
  const pick = (candidates: string[]) => (alternative && candidates.length > 1 ? candidates[1] : candidates[0]);
  if (direction === 'parent') {
    const known = new Set(rows.map((r) => r.hash));
    return pick((rows.find((r) => r.hash === hash)?.parents ?? []).filter((p) => known.has(p)));
  }
  // A child that continues the branch (as its first parent) comes before one that merged it.
  const children = rows.filter((r) => r.parents.includes(hash));
  return pick([
    ...children.filter((c) => c.parents[0] === hash),
    ...children.filter((c) => c.parents[0] !== hash),
  ].map((c) => c.hash));
}
