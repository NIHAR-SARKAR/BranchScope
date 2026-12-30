/** What the side bar shows, and what it asks for. Dates arrive already formatted. */

export type CommitType = 'feat' | 'fix' | 'docs' | 'refactor' | 'test' | 'merge' | 'other';

export interface DashboardCommit {
  hash: string;
  type: CommitType;
  /** The message without the `type:` prefix, which the label shows. */
  title: string;
  when: string;
  tooltip: string;
  isUnpushed: boolean;
}

export interface DashboardFile {
  path: string;
  status: string;
  staged: boolean;
  insertions: number;
  deletions: number;
}

export interface DashboardBranch {
  name: string;
  hash: string;
  current: boolean;
  ahead: number;
  behind: number;
  /** All its commits are in the checked-out branch. */
  merged: boolean;
  when: string;
}

export interface DashboardStash {
  hash: string;
  message: string;
  when: string;
}

/** How the checked-out branch and the one it is compared with have moved apart. */
export interface BranchMap {
  base: string;
  /** The base is the upstream of the branch, so the branch's own commits are still to be pushed. */
  isUpstream: boolean;
  ahead: number;
  behind: number;
}

export const sectionIds = ['changes', 'commits', 'incoming', 'activity', 'branches', 'stashes'] as const;
export type SectionId = (typeof sectionIds)[number];
export type OpenSections = Record<SectionId, boolean>;

export const defaultOpenSections: OpenSections = {
  changes: true,
  commits: true,
  incoming: false,
  activity: false,
  branches: false,
  stashes: false,
};

export interface Dashboard {
  repository: string;
  /** Branch name, or what is checked out instead. */
  title: string;
  isDetached: boolean;
  /** Such as "3 to push · last commit 2 hours ago". */
  subtitle: string;
  upstream?: string;
  hasRemote: boolean;
  ahead: number;
  behind: number;
  operation?: { name: string; conflicts: number };
  map?: BranchMap;
  changes: number;
  files: DashboardFile[];
  commits: DashboardCommit[];
  /** There is more history than is listed. */
  hasOlder: boolean;
  incoming: DashboardCommit[];
  /** Commits per day, oldest first, ending today. */
  activity: number[];
  branches: DashboardBranch[];
  stashes: DashboardStash[];
}

export type ExtToDashboard =
  | { type: 'data'; payload: { dashboard: Dashboard | null; open: OpenSections } }
  | { type: 'failed'; payload: { message: string } };

export type DashboardToExt =
  | { type: 'ready' | 'openGraph' | 'commit' | 'stash' | 'fetch' | 'pull' | 'push' }
  | { type: 'openCommit' | 'applyStash'; payload: { hash: string } }
  | { type: 'openFile'; payload: { path: string; staged: boolean } }
  | { type: 'toggle'; payload: { section: SectionId; open: boolean } };
