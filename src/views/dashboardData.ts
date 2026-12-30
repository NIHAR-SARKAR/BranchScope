import * as path from 'path';
import type { GitClient } from '../git/gitClient';
import type { CommitType, Dashboard, DashboardCommit, DashboardFile } from '../shared/dashboard';
import { formatDate, formatFullDate } from '../shared/dates';
import { operationNames, type ChangedFile, type DateFormat, type GitCommit } from '../shared/messages';

const COMMITS = 30;
const BRANCHES = 50;
export const ACTIVITY_DAYS = 14;

export interface DashboardSettings {
  dateFormat: DateFormat;
  dateType: 'author' | 'commit';
}

/** Splits `feat(scope): text` into a label and the rest. */
export function describeMessage(message: string, isMerge: boolean): { type: CommitType; title: string } {
  if (isMerge) return { type: 'merge', title: message.replace(/^Merge (remote-tracking )?(branch |pull request )?/, '') };
  const [, prefix, scope, rest] = message.match(/^(feat|fix|docs|refactor|test)(?:\(([^)]*)\))?!?:\s*(.+)$/i) ?? [];
  if (!prefix) return { type: 'other', title: message };
  return { type: prefix.toLowerCase() as CommitType, title: scope ? `${scope}: ${rest}` : rest };
}

/** Fits more of a message into the narrow panel: "21 hours ago" becomes "21h". */
export function shortAge(age: string): string {
  if (age === 'just now') return 'now';
  return age.replace(/^(\d+) (minute|hour|day|week|month|year)s? ago$/, (_, n, unit) => n + (unit === 'month' ? 'mo' : unit[0]));
}

/** Counts dates per calendar day, ending with today. */
export function countByDay(dates: string[], days: number, now = new Date()): number[] {
  const day = (date: Date) => Date.UTC(date.getFullYear(), date.getMonth(), date.getDate()) / 86_400_000;
  const counts = new Array<number>(days).fill(0);
  for (const date of dates) {
    const age = day(now) - day(new Date(date));
    if (age >= 0 && age < days) counts[days - 1 - age]++;
  }
  return counts;
}

export async function readDashboard(git: GitClient, settings: DashboardSettings): Promise<Dashboard> {
  const [status, recent, remotes, branches, stashes] = await Promise.all([
    git.getStatus(),
    git.getRecent(COMMITS),
    git.getRemotes(),
    git.getBranchOverview(BRANCHES),
    git.getStashes(),
  ]);
  const { upstream, ahead, behind } = recent;
  const [map, days, tree] = await Promise.all([
    status.head ? git.getBranchMap(status.branch, upstream) : undefined,
    status.head ? git.getCommitDates(ACTIVITY_DAYS) : [],
    status.changes ? git.getWorkingTree() : undefined,
  ]);

  const when = (date: string) => formatDate(date, settings.dateFormat);
  const toCommit = (commit: GitCommit, isUnpushed: boolean): DashboardCommit => {
    const date = settings.dateType === 'commit' ? commit.commitDate : commit.date;
    return {
      hash: commit.hash,
      ...describeMessage(commit.message, commit.parents.length > 1),
      when: shortAge(when(date)),
      // Plain text: a commit message must not become a link or a command.
      tooltip: [commit.message, '', `${commit.author}, ${formatFullDate(date)}`, commit.shortHash + (isUnpushed ? ' (not pushed)' : '')].join('\n'),
      isUnpushed,
    };
  };

  const toFile = (file: ChangedFile, staged: boolean, mark: string = file.status): DashboardFile => ({
    path: file.path,
    status: mark,
    staged,
    insertions: file.insertions,
    deletions: file.deletions,
  });
  const files = tree
    ? [
        ...tree.conflicts.map((c): DashboardFile => ({ path: c.path, status: '!', staged: false, insertions: 0, deletions: 0 })),
        ...tree.staged.map((f) => toFile(f, true)),
        ...tree.unstaged.map((f) => toFile(f, false)),
      ]
    : [];

  const last = recent.commits[0];
  const state = !status.branch
    ? 'no branch checked out'
    : !upstream
      ? 'not on a remote yet'
      : ahead || behind
        ? [ahead && `${ahead} to push`, behind && `${behind} to pull`].filter(Boolean).join(', ')
        : 'up to date';

  return {
    repository: path.basename(git.root),
    title: status.branch ?? `Detached at ${status.head?.slice(0, 7)}`,
    isDetached: !status.branch,
    subtitle: [state, last && `last commit ${when(last.commitDate)}`].filter(Boolean).join(' · '),
    upstream,
    hasRemote: remotes.length > 0,
    ahead,
    behind,
    operation: status.operation && { name: operationNames[status.operation], conflicts: status.conflicts },
    map,
    changes: status.changes,
    files,
    commits: recent.commits.map((c) => toCommit(c, recent.unpushed.has(c.hash))),
    hasOlder: recent.commits.length === COMMITS,
    incoming: recent.incoming.map((c) => toCommit(c, false)),
    activity: countByDay(days, ACTIVITY_DAYS),
    branches: branches.map(({ date, ...branch }) => ({ ...branch, when: when(date) })),
    stashes: stashes.map((s) => ({ hash: s.hash, message: s.message, when: when(s.date) })),
  };
}
