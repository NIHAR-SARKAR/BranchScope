import { create } from 'zustand';
import type {
  ChangedFile,
  DiffStats,
  GitCommit,
  GitCommitDetail,
  GraphSettings,
  RepoEntry,
  RepoState,
  TagDetail,
  UiState,
} from '../../shared/messages';
import type { SearchScope } from '../utils/search';

export interface Comparison {
  from: string;
  to: string;
  stats: DiffStats;
  files: ChangedFile[];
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
  hasMore: boolean;
  loading: boolean;
  error: string | null;

  hiddenRefs: Set<string>;
  showRemotes: boolean;
  fileHistoryPath: string | null;

  searchText: string;
  searchScope: SearchScope;
  fileMatches: { text: string; hashes: Set<string> } | null;

  selectedHash: string | null;
  detail: GitCommitDetail | null;
  comparison: Comparison | null;
  tag: TagDetail | null;
  /** Files left to review in the commit or comparison with this key. */
  review: { key: string; remaining: Set<string> } | null;
  /** Branches and tags that include a commit, by hash. */
  containing: Map<string, { refs: string[]; inHead: boolean }>;
  /** Row to bring into view; a new object scrolls again. */
  scrollTarget: { hash: string } | null;
  zoom: number;
}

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
  },
  root: null,
  repos: [],
  repoState: null,
  commits: [],
  rows: [],
  hasMore: false,
  loading: true,
  error: null,
  hiddenRefs: new Set(),
  showRemotes: true,
  fileHistoryPath: null,
  searchText: '',
  searchScope: 'message',
  fileMatches: null,
  selectedHash: null,
  detail: null,
  comparison: null,
  tag: null,
  review: null,
  containing: new Map(),
  scrollTarget: null,
  zoom: 1,
};

export const useGraphStore = create<GraphState>(() => initialState);
