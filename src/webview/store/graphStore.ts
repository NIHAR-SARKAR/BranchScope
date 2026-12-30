import { create } from 'zustand';
import type { CollapsedRows } from '../utils/collapse';
import type {
  ChangedFile,
  DialogSpec,
  DialogState,
  DialogValues,
  DiffStats,
  GitCommit,
  GitCommitDetail,
  GraphSettings,
  RebasePlan,
  RebaseStep,
  ReflogEntry,
  RepoEntry,
  RepoState,
  TagDetail,
  UiState,
  WorkingTree,
} from '../../shared/messages';
import type { SearchScope } from '../../shared/search';

export interface Comparison {
  from: string;
  to: string;
  stats: DiffStats;
  files: ChangedFile[];
}

/** What has been entered in the commit panel. */
export interface CommitForm {
  message: string;
  amend: boolean;
  signOff: boolean;
  newBranch: string;
  author: string;
  date: string;
}

/** What has been entered in the filter bar. */
export interface FilterForm {
  author: string;
  since: string;
  until: string;
  noMerges: boolean;
  onlyLabelled: boolean;
  from: string;
  to: string;
}

export interface OpenDialog {
  id: number;
  spec: DialogSpec;
  values: DialogValues;
  state: DialogState;
}

/** An interactive rebase being prepared. */
export interface RebaseDraft {
  plan: RebasePlan;
  steps: RebaseStep[];
  autostash: boolean;
  moveBranches: boolean;
}

export interface GraphState {
  settings: GraphSettings;
  ui: UiState;
  root: string | null;
  repos: RepoEntry[];
  /** Branches, stashes and status; null until the extension has answered. */
  repoState: RepoState | null;

  commits: GitCommit[];
  /** Commits plus stashes and uncommitted changes; kept up to date by the controller. */
  rows: GitCommit[];
  /** The rows of the graph, where some can stand for several commits. */
  shown: CollapsedRows;
  /** Commits that are shown although the ones around them are collapsed. */
  revealed: Set<string>;
  /**
   * How the loaded commits were filtered: `list` when any of them can be missing in between,
   * `range` when they are still one piece of history.
   */
  limit: 'list' | 'range' | null;
  hasMore: boolean;
  loading: boolean;
  /** The search or filter has changed, but the commits shown are still the previous ones. */
  isOutdated: boolean;
  error: string | null;

  hiddenRefs: Set<string>;
  showRemotes: boolean;
  fileHistoryPath: string | null;

  searchText: string;
  searchScope: SearchScope;
  searchRegex: boolean;
  /** Show only matches, from the whole history, instead of highlighting them. */
  searchAll: boolean;
  filter: FilterForm;
  showFilter: boolean;
  fileMatches: { text: string; hashes: Set<string> } | null;

  /** The row selected last, whose details are shown. */
  selectedHash: string | null;
  /** All selected rows, including `selectedHash`. */
  selection: string[];
  detail: GitCommitDetail | null;
  comparison: Comparison | null;
  tag: TagDetail | null;
  workingTree: WorkingTree | null;
  commitForm: CommitForm;
  dialog: OpenDialog | null;
  rebase: RebaseDraft | null;
  /** Shown instead of the graph. */
  reflog: { ref: string; entries: ReflogEntry[] } | null;
  /** The files of a commit; undefined until the extension has answered. */
  browse: { hash: string; files?: { paths: string[]; submodules: string[] } } | null;
  /** Files left to review in the commit or comparison with this key. */
  review: { key: string; remaining: Set<string> } | null;
  /** Branches and tags that include a commit, by hash. */
  containing: Map<string, { refs: string[]; inHead: boolean }>;
  /** Row to bring into view; a new object scrolls again. */
  scrollTarget: { hash: string } | null;
  /** The tip that is shown. */
  tip: number | null;
  zoom: number;
}

export const emptyForm: CommitForm = { message: '', amend: false, signOff: false, newBranch: '', author: '', date: '' };

export const emptyFilter: FilterForm = { author: '', since: '', until: '', noMerges: false, onlyLabelled: false, from: '', to: '' };

export const initialState: GraphState = {
  settings: {
    showRemoteBranches: true,
    showTags: true,
    showStashes: true,
    showUncommittedChanges: true,
    showCurrentBranchOnly: false,
    dateFormat: 'relative',
    dateType: 'author',
    graphStyle: 'bezier',
    graphColors: [],
    commitLimit: 500,
    loadMoreAutomatically: true,
    zoomLevel: 1,
    scrollToHead: false,
    muteMergeCommits: true,
    muteUnreachableCommits: false,
    renderMarkdown: true,
    renderEmoji: true,
    alwaysSignOff: false,
    issueLinks: [],
    branchPatterns: [],
  },
  ui: {
    detailsLocation: 'right',
    detailsWidth: 380,
    detailsHeight: 280,
    fileView: 'tree',
    columns: {
      date: { visible: true, width: 120 },
      author: { visible: true, width: 150 },
      hash: { visible: true, width: 80 },
    },
    collapse: false,
    tipsSeen: false,
  },
  root: null,
  repos: [],
  repoState: null,
  commits: [],
  rows: [],
  shown: { rows: [], runOf: new Map() },
  revealed: new Set(),
  limit: null,
  hasMore: false,
  loading: true,
  isOutdated: false,
  error: null,
  hiddenRefs: new Set(),
  showRemotes: true,
  fileHistoryPath: null,
  searchText: '',
  searchScope: 'all',
  searchRegex: false,
  searchAll: false,
  filter: emptyFilter,
  showFilter: false,
  fileMatches: null,
  selectedHash: null,
  selection: [],
  detail: null,
  comparison: null,
  tag: null,
  workingTree: null,
  commitForm: emptyForm,
  dialog: null,
  rebase: null,
  reflog: null,
  browse: null,
  review: null,
  containing: new Map(),
  scrollTarget: null,
  tip: null,
  zoom: 1,
};

export const useGraphStore = create<GraphState>(() => initialState);
