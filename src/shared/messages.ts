/** Stands for the working tree wherever a commit hash is expected. */
export const UNCOMMITTED = 'uncommitted';

export interface GitRef {
  /** Full ref name, e.g. `refs/remotes/origin/main`. Unique within a repository. */
  fullName: string;
  /** Short name without the remote prefix, e.g. `main`. */
  name: string;
  type: 'head' | 'remote' | 'tag';
  remote?: string;
}

export interface GitCommit {
  hash: string;
  shortHash: string;
  parents: string[];
  message: string;
  author: string;
  email: string;
  /** Strict ISO 8601 author date. */
  date: string;
  /** Strict ISO 8601 commit date. */
  commitDate: string;
  refs: GitRef[];
  /** Set on rows that show a stash instead of a commit. */
  stash?: GitStash;
}

export interface GitBranch extends GitRef {
  type: 'head' | 'remote';
  hash: string;
  current: boolean;
  upstream?: string;
  ahead: number;
  behind: number;
}

export type FileStatus = 'A' | 'M' | 'D' | 'R' | 'C' | 'T' | 'U';

export interface ChangedFile {
  path: string;
  /** Previous path of a renamed or copied file. */
  oldPath?: string;
  /** Commit holding the file when it is not the one being shown. */
  revision?: string;
  status: FileStatus;
  insertions: number;
  deletions: number;
}

/** A file git could not merge. */
export interface ConflictFile {
  path: string;
  oursDeleted: boolean;
  theirsDeleted: boolean;
}

/** Uncommitted changes, as the commit panel shows them. */
export interface WorkingTree {
  staged: ChangedFile[];
  /** Changes that are not staged, including untracked files. */
  unstaged: ChangedFile[];
  conflicts: ConflictFile[];
  /** Names of the two sides of the conflicts, such as branches. */
  ours: string;
  theirs: string;
  /** Full message of the last commit, for amending it. */
  headMessage: string;
  /** A remote branch that already contains the last commit. */
  headPushedTo?: string;
  /** Message git suggests for the commit, e.g. after a merge. */
  preparedMessage: string;
  recentMessages: string[];
}

export interface CommitOptions {
  message: string;
  amend?: boolean;
  signOff?: boolean;
  /** Creates this branch and commits there. */
  newBranch?: string;
  /** `Name <email>`, when it is not the user. */
  author?: string;
  /** Local ISO 8601 date, when it is not now. */
  date?: string;
}

export interface DiffStats {
  files: number;
  insertions: number;
  deletions: number;
}

export interface GitCommitDetail {
  hash: string;
  parents: string[];
  /** Commit message without its subject line. */
  body: string;
  committer: string;
  committerEmail: string;
  commitDate: string;
  /** Git's `%G?` signature code; `N` when unsigned. */
  signature: string;
  stats: DiffStats;
  changedFiles: ChangedFile[];
}

export interface GitStash {
  index: number;
  name: string;
  hash: string;
  /** Commit the stash was created on. */
  base: string;
  message: string;
  date: string;
}

export type GitOperation = 'merge' | 'rebase' | 'cherry-pick' | 'revert';

export interface RepoStatus {
  /** Commit HEAD points at; undefined in a repository without commits. */
  head?: string;
  /** Checked-out branch; undefined when HEAD is detached. */
  branch?: string;
  changes: number;
  staged: number;
  conflicts: number;
  /** Operation git is waiting for the user to finish. */
  operation?: GitOperation;
  /** How far a rebase has come. */
  rebase?: { step: number; total: number; /** Stopped so that the last commit can be changed. */ isEditing: boolean };
}

export interface RepoState {
  root: string;
  branches: GitBranch[];
  remotes: string[];
  /** Web page of the repository, when its remote has one. */
  webUrl?: string;
  stashes: GitStash[];
  status: RepoStatus;
  /** The change to the history that can be undone. */
  undo?: string;
}

export type RebaseAction = 'pick' | 'reword' | 'squash' | 'fixup' | 'edit' | 'drop';

export interface RebaseCommit {
  hash: string;
  shortHash: string;
  author: string;
  date: string;
  message: string;
  /** Other local branches that point at this commit. */
  branches: string[];
}

/** Commits a rebase would rewrite, oldest first. */
export interface RebasePlan {
  /** Commit they are put on; undefined when the first commit is among them. */
  base?: string;
  name: string;
  head: string;
  branch?: string;
  commits: RebaseCommit[];
  /** How many of them are already on a remote. */
  pushed: number;
  /** Number of uncommitted changes. */
  changes: number;
  canMoveBranches: boolean;
}

export interface RebaseStep {
  hash: string;
  action: RebaseAction;
  /** Message for the commit, or for the one that several are squashed into. */
  message?: string;
}

export interface RepoEntry {
  root: string;
  name: string;
}

export type GraphStyle = 'bezier' | 'straight' | 'angular';
export type DateFormat = 'relative' | 'iso' | 'short';

export type CommitOrder = 'topo' | 'date' | 'author-date';

export interface IssueLink {
  /** Regular expression, e.g. `#(\\d+)`. */
  pattern: string;
  /** Address in which `$1`, `$2`, … stand for the captured groups. */
  url: string;
}

export interface BranchPattern {
  name: string;
  /** Glob matched against names such as `main` or `origin/feature/x`. */
  glob: string;
}

export interface GraphSettings {
  showRemoteBranches: boolean;
  showTags: boolean;
  showStashes: boolean;
  showUncommittedChanges: boolean;
  showCurrentBranchOnly: boolean;
  dateFormat: DateFormat;
  dateType: 'author' | 'commit';
  graphStyle: GraphStyle;
  graphColors: string[];
  commitLimit: number;
  loadMoreAutomatically: boolean;
  zoomLevel: number;
  scrollToHead: boolean;
  muteMergeCommits: boolean;
  muteUnreachableCommits: boolean;
  renderMarkdown: boolean;
  renderEmoji: boolean;
  /** VS Code's own setting for adding a sign-off to every commit. */
  alwaysSignOff: boolean;
  issueLinks: IssueLink[];
  branchPatterns: BranchPattern[];
}

/** Layout choices made in the graph itself, remembered between sessions. */
export interface UiState {
  detailsLocation: 'right' | 'bottom';
  detailsWidth: number;
  detailsHeight: number;
  fileView: 'tree' | 'list';
  columns: Record<ColumnId, { visible: boolean; width: number }>;
}
export type ColumnId = 'date' | 'author' | 'hash';

export type DialogValue = string | boolean;
export type DialogValues = Record<string, DialogValue>;

interface FieldBase {
  name: string;
  label: string;
  hint?: string;
  /** Shows the field only while another one has one of these values. */
  when?: { name: string; is: DialogValue[] };
}
export type DialogField =
  | (FieldBase & { kind: 'text'; value: string; placeholder?: string; multiline?: boolean })
  | (FieldBase & { kind: 'check'; value: boolean })
  | (FieldBase & { kind: 'radio' | 'select'; value: string; options: { value: string; label: string; hint?: string }[] });

/** A form shown above the graph. */
export interface DialogSpec {
  title: string;
  fields: DialogField[];
  /** Text of the button that confirms. */
  action: string;
}

/** What follows from the values entered so far. */
export interface DialogState {
  /** The Git command that would run. */
  command?: string;
  /** Prevents confirming. An empty text does so without an explanation. */
  error?: string;
  /** What would be lost; also marks the action as dangerous. */
  warning?: string;
  /** Files that would be affected. */
  list?: string[];
}

export interface TagDetail {
  name: string;
  tagger: string;
  email: string;
  date: string;
  message: string;
}

/** Which part of the history the graph shows. */
export interface LogQuery {
  /** Full names of branches whose history should not be shown. */
  hiddenRefs: string[];
  showRemotes: boolean;
  /** When set, show the history of this file (relative to the repository root). */
  filePath?: string;
}

export type ExtToWebMessage =
  | { type: 'settings'; payload: GraphSettings }
  | { type: 'uiState'; payload: Partial<UiState> }
  | { type: 'repoInfo'; payload: { root: string; repos: RepoEntry[]; filePath?: string; draft: string } }
  | { type: 'repoState'; payload: RepoState }
  | { type: 'commits'; payload: { requestId: number; offset: number; commits: GitCommit[]; hasMore: boolean } }
  | { type: 'commitsFailed'; payload: { requestId: number; message: string } }
  | { type: 'commitDetails'; payload: GitCommitDetail }
  | { type: 'workingTree'; payload: WorkingTree }
  | { type: 'rebasePlan'; payload: RebasePlan }
  | { type: 'rebaseStarted' }
  /** The commit message was used and can be cleared. */
  | { type: 'committed' }
  | { type: 'dialog'; payload: { id: number; spec: DialogSpec; state: DialogState } }
  | { type: 'dialogState'; payload: { id: number; state: DialogState } }
  | { type: 'dialogClosed'; payload: { id: number } }
  | { type: 'comparison'; payload: { from: string; to: string; stats: DiffStats; files: ChangedFile[] } }
  | { type: 'fileMatches'; payload: { text: string; hashes: string[] } }
  | { type: 'containing'; payload: { hash: string; refs: string[]; inHead: boolean } }
  | { type: 'tagDetails'; payload: TagDetail }
  /** Files not reviewed yet; null when the comparison is not under review. */
  | { type: 'review'; payload: { key: string; remaining: string[] | null } }
  /** Opens a commit, or the comparison of two. */
  | { type: 'open'; payload: { from?: string; to: string } }
  | { type: 'reload' }
  | { type: 'toggleRemotes' };

export type ResetMode = 'soft' | 'mixed' | 'hard';

export type WebToExtMessage =
  | { type: 'ready' }
  | { type: 'selectRepo'; payload: { root: string } }
  | { type: 'requestCommits'; payload: { requestId: number; offset: number; limit: number; query: LogQuery } }
  | { type: 'requestRepoState' }
  | { type: 'requestCommitDetails'; payload: { hash: string; isStash?: boolean } }
  | { type: 'requestWorkingTree' }
  | { type: 'stage' | 'unstage' | 'discardFiles'; payload: { files: ChangedFile[] } }
  | { type: 'openWorkingTreeDiff'; payload: { file: ChangedFile; staged: boolean } }
  /** Opens a diff in which single lines can be staged. */
  | { type: 'stageLines'; payload: { file: ChangedFile } }
  | { type: 'ignore'; payload: { pattern: string } }
  | { type: 'resolveConflicts'; payload: { files: ConflictFile[]; using: 'ours' | 'theirs' | 'file' } }
  | { type: 'openMergeEditor'; payload: { path: string } }
  /** Stages the given files first. */
  | { type: 'commit'; payload: { options: CommitOptions; stage: ChangedFile[]; push: boolean } }
  | { type: 'saveDraft'; payload: { root: string; message: string } }
  | { type: 'dialogChanged' | 'dialogConfirmed'; payload: { id: number; values: DialogValues } }
  | { type: 'dialogCancelled'; payload: { id: number } }
  | { type: 'requestContaining'; payload: { hash: string } }
  | { type: 'saveUiState'; payload: UiState }
  | { type: 'startReview'; payload: { key: string; files: string[] } }
  | { type: 'setReviewed'; payload: { key: string; path: string; reviewed: boolean } }
  | { type: 'endReview'; payload: { key: string } }
  | { type: 'openFile'; payload: { path: string } }
  | { type: 'openFileAtRevision'; payload: { hash: string; path: string } }
  | { type: 'compareWithWorkingFile'; payload: { hash: string; path: string } }
  | { type: 'copyText'; payload: { text: string } }
  | { type: 'openSettings' | 'openSourceControl' | 'manageRemotes' }
  | { type: 'requestComparison'; payload: { from: string; to: string } }
  | { type: 'requestFileMatches'; payload: { text: string; query: LogQuery } }
  | { type: 'openFileDiff'; payload: { from?: string; to: string; file: ChangedFile } }
  | { type: 'openRemote'; payload: { hash: string } }
  | { type: 'checkoutCommit'; payload: { hash: string } }
  | { type: 'createBranch'; payload: { hash: string } }
  /** Newest first, as in the graph. */
  | { type: 'cherryPick' | 'revert' | 'combineCommits'; payload: { hashes: string[] } }
  | { type: 'reword' | 'fixup' | 'planRebase'; payload: { hash: string } }
  | { type: 'startRebase'; payload: { plan: RebasePlan; steps: RebaseStep[]; autostash: boolean; moveBranches: boolean } }
  | { type: 'undo' }
  | { type: 'reset'; payload: { hash: string } }
  | { type: 'addTag'; payload: { hash: string } }
  | { type: 'mergeCommit' | 'dropCommit'; payload: { hash: string } }
  | { type: 'deleteTag' | 'pushTag' | 'showTag'; payload: { name: string } }
  | { type: 'pushBranch' | 'createPullRequest'; payload: { name: string } }
  | { type: 'pullBranch' | 'fetchIntoLocal' | 'deleteRemoteBranch'; payload: { ref: GitRef } }
  /** A branch label was dropped on another one. */
  | { type: 'combineBranches'; payload: { source: GitRef; target: GitRef } }
  | { type: 'stashChanges' | 'discardChanges' | 'cleanUntracked' }
  | { type: 'stashBranch'; payload: { stash: GitStash } }
  | { type: 'checkoutBranch'; payload: { ref: GitRef } }
  | { type: 'mergeBranch'; payload: { ref: GitRef } }
  | { type: 'rebaseOnto'; payload: { ref: GitRef } }
  | { type: 'renameBranch'; payload: { name: string } }
  | { type: 'deleteBranch'; payload: { name: string } }
  | { type: 'stashApply' | 'stashPop' | 'stashDrop'; payload: { stash: GitStash } }
  | { type: 'fetch' | 'pull' | 'push' }
  | { type: 'fetchWithOptions' | 'pullWithOptions' }
  | { type: 'continueOperation' | 'skipOperation' | 'abortOperation' };
