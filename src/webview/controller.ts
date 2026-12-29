import { UNCOMMITTED } from '../shared/messages';
import type {
  ExtToWebMessage,
  GitCommit,
  GraphSettings,
  LogQuery,
  RepoState,
  UiState,
  WebToExtMessage,
} from '../shared/messages';
import { initialState, useGraphStore } from './store/graphStore';
import { setPalette } from './utils/colorManager';
import { buildRows, findRelative } from './utils/rows';
import type { SearchScope } from './utils/search';

// All communication with the extension, and the state changes it causes.

interface VsCodeApi {
  postMessage(message: WebToExtMessage): void;
}

const { getState, setState } = useGraphStore;

const FILE_SEARCH_DELAY_MS = 300;

let api: VsCodeApi | undefined;
let lastRequestId = 0;
/** The only commit request whose answer is still wanted. */
let pendingRequest: number | null = null;
/** Commits received so far, which is where the next page starts. */
let nextOffset = 0;
let settingsApplied = false;
/** The initial view (visible branches, scroll position) still has to be set up. */
let isFirstState = false;
/** Commit to scroll to, loading more history until it is found. */
let seeking: string | null = null;
let saveUiTimer: ReturnType<typeof setTimeout> | undefined;
let fileSearchTimer: ReturnType<typeof setTimeout> | undefined;

export function connect(vscodeApi: VsCodeApi): void {
  api = vscodeApi;
  lastRequestId = 0;
  pendingRequest = null;
  nextOffset = 0;
  settingsApplied = false;
  isFirstState = false;
  seeking = null;
  setState(initialState, true);
  post({ type: 'ready' });
}

export function post(message: WebToExtMessage): void {
  api?.postMessage(message);
}

useGraphStore.subscribe((state, previous) => {
  const { commits, repoState, fileHistoryPath, settings } = state;
  if (
    commits === previous.commits &&
    repoState === previous.repoState &&
    fileHistoryPath === previous.fileHistoryPath &&
    settings === previous.settings
  ) {
    return;
  }
  const rows = buildRows({
    commits,
    stashes: repoState?.stashes ?? [],
    status: repoState?.status,
    isFileHistory: !!fileHistoryPath,
    showStashes: settings.showStashes,
    showUncommitted: settings.showUncommittedChanges,
  });
  setState({ rows });
});

function currentQuery(): LogQuery {
  const { hiddenRefs, showRemotes, fileHistoryPath } = getState();
  return { hiddenRefs: [...hiddenRefs], showRemotes, filePath: fileHistoryPath ?? undefined };
}

function requestCommits(offset: number, limit: number): void {
  pendingRequest = ++lastRequestId;
  setState({ loading: true });
  post({ type: 'requestCommits', payload: { requestId: pendingRequest, offset, limit, query: currentQuery() } });
}

/** Loads the first page again, e.g. because a filter changed. */
function restart(): void {
  requestCommits(0, getState().settings.commitLimit);
  requestFileMatches();
}

/** Reloads what is currently shown, keeping the loaded depth and thus the scroll position. */
export function refresh(): void {
  const { commits, settings } = getState();
  requestCommits(0, Math.max(settings.commitLimit, commits.length));
  post({ type: 'requestRepoState' });
  requestFileMatches();
  // Branches may have moved.
  setState({ containing: new Map() });
}

export function loadMore(): void {
  const { hasMore, settings } = getState();
  if (pendingRequest !== null || !hasMore) return;
  requestCommits(nextOffset, settings.commitLimit);
}

export function handleMessage(message: ExtToWebMessage): void {
  switch (message.type) {
    case 'settings':
      applySettings(message.payload);
      break;

    case 'uiState':
      setState({ ui: { ...initialState.ui, ...message.payload } });
      break;

    case 'repoInfo': {
      const { root, repos, filePath } = message.payload;
      const changed = root !== getState().root;
      setState({
        root,
        repos,
        fileHistoryPath: filePath ?? null,
        ...(changed ? { hiddenRefs: new Set<string>(), repoState: null, commits: [], hasMore: false } : {}),
      });
      isFirstState ||= changed;
      seeking = null;
      clearSelection();
      restart();
      post({ type: 'requestRepoState' });
      break;
    }

    case 'repoState':
      if (message.payload.root === getState().root) receiveRepoState(message.payload);
      break;

    case 'commits':
      receiveCommits(message.payload);
      break;

    case 'commitsFailed':
      if (message.payload.requestId !== pendingRequest) break;
      pendingRequest = null;
      seeking = null;
      // Not retrying automatically: the same request would most likely fail again.
      setState({ loading: false, hasMore: false, error: message.payload.message });
      break;

    case 'commitDetails':
      if (message.payload.hash === getState().selectedHash) setState({ detail: message.payload });
      break;

    case 'comparison':
      setState({ comparison: message.payload, tag: null });
      break;

    case 'containing': {
      const { hash, refs, inHead } = message.payload;
      setState({ containing: new Map(getState().containing).set(hash, { refs, inHead }) });
      break;
    }

    case 'tagDetails':
      setState({ tag: message.payload });
      break;

    case 'review': {
      const { key, remaining } = message.payload;
      if (key === reviewKey()) setState({ review: remaining && { key, remaining: new Set(remaining) } });
      break;
    }

    case 'open': {
      const { from, to } = message.payload;
      if (from) {
        clearSelection();
        post({ type: 'requestComparison', payload: { from, to } });
      } else {
        selectCommit(to);
      }
      scrollToCommit(to);
      break;
    }

    case 'fileMatches':
      setState({ fileMatches: { text: message.payload.text, hashes: new Set(message.payload.hashes) } });
      break;

    case 'reload':
      refresh();
      break;

    case 'toggleRemotes':
      toggleRemotes();
      break;
  }
}

function applySettings(settings: GraphSettings): void {
  const previous = getState().settings;
  setPalette(settings.graphColors);
  setState({ settings });
  // These two can also be changed in the graph; only follow the setting when it changes.
  if (!settingsApplied || settings.zoomLevel !== previous.zoomLevel) setState({ zoom: settings.zoomLevel });
  if (!settingsApplied || settings.showRemoteBranches !== previous.showRemoteBranches) {
    if (settings.showRemoteBranches !== getState().showRemotes) {
      setState({ showRemotes: settings.showRemoteBranches });
      if (settingsApplied) restart();
    }
  }
  settingsApplied = true;
}

function receiveCommits(payload: { requestId: number; offset: number; commits: GitCommit[]; hasMore: boolean }): void {
  if (payload.requestId !== pendingRequest) return;
  pendingRequest = null;
  nextOffset = payload.offset + payload.commits.length;

  let commits = payload.commits;
  if (payload.offset > 0) {
    // Pages overlap when commits were added since the previous one was loaded.
    const loaded = getState().commits;
    const known = new Set(loaded.map((c) => c.hash));
    commits = [...loaded, ...commits.filter((c) => !known.has(c.hash))];
  }
  setState({ commits, hasMore: payload.hasMore, loading: false, error: null });

  if (seeking) {
    scrollToCommit(seeking);
    return;
  }
  const { selectedHash, rows } = getState();
  if (selectedHash && !rows.some((r) => r.hash === selectedHash)) clearSelection();
}

function receiveRepoState(repoState: RepoState): void {
  setState({ repoState });
  const { settings, selectedHash, rows, fileHistoryPath } = getState();

  // The working tree has no fixed content, so its details are read again.
  if (selectedHash === UNCOMMITTED) {
    if (rows[0]?.hash === UNCOMMITTED) requestDetails(UNCOMMITTED);
    else clearSelection();
  }

  if (!isFirstState) return;
  isFirstState = false;
  const current = repoState.branches.find((b) => b.current);
  if (settings.showCurrentBranchOnly && current && !fileHistoryPath) {
    const hidden = repoState.branches.filter((b) => b !== current && `${b.remote}/${b.name}` !== current.upstream);
    setHiddenRefs(new Set(hidden.map((b) => b.fullName)));
  }
  if (settings.scrollToHead && repoState.status.head) scrollToCommit(repoState.status.head);
}

/** Brings a commit into view, loading more history if necessary. */
export function scrollToCommit(hash: string): void {
  seeking = null;
  if (getState().rows.some((r) => r.hash === hash)) {
    setState({ scrollTarget: { hash } });
  } else if (pendingRequest !== null || getState().hasMore) {
    seeking = hash;
    loadMore();
  }
}

export function clearSelection(): void {
  setState({ selectedHash: null, detail: null, comparison: null, tag: null, review: null });
}

export function selectCommit(hash: string): void {
  setState({ selectedHash: hash, detail: null, comparison: null, tag: null, review: null });
  requestDetails(hash);
}

function requestDetails(hash: string): void {
  const isStash = !!getState().rows.find((r) => r.hash === hash)?.stash;
  post({ type: 'requestCommitDetails', payload: { hash, isStash } });
}

/** Selects a row and scrolls to it. */
export function revealCommit(hash: string): void {
  selectCommit(hash);
  scrollToCommit(hash);
}

/** Compares two rows, always from the older to the newer one. */
export function compareCommits(a: string, b: string): void {
  const { rows } = getState();
  const position = (hash: string) => {
    const index = rows.findIndex((r) => r.hash === hash);
    // What is not loaded yet is older than everything that is.
    return index === -1 ? rows.length : index;
  };
  const isOlder = position(a) > position(b);
  post({ type: 'requestComparison', payload: isOlder ? { from: a, to: b } : { from: b, to: a } });
}

/** Moves the selection to the row above or below. */
export function selectAdjacent(offset: 1 | -1): void {
  const { rows, selectedHash } = getState();
  const next = rows[rows.findIndex((r) => r.hash === selectedHash) + offset];
  if (selectedHash && next) revealCommit(next.hash);
}

/** Moves the selection along the branch. */
export function selectRelative(direction: 'parent' | 'child', alternative: boolean): void {
  const { rows, selectedHash } = getState();
  const next = selectedHash && findRelative(rows, selectedHash, direction, alternative);
  if (next) revealCommit(next);
}

/** Moves to the next or previous stash, starting over at the end. */
export function selectStash(direction: 1 | -1): void {
  const { rows, selectedHash } = getState();
  const stashes = rows.filter((r) => r.stash);
  if (stashes.length === 0) return;
  const current = stashes.findIndex((r) => r.hash === selectedHash);
  const next = current === -1 ? (direction === 1 ? 0 : -1) : current + direction;
  revealCommit(stashes[(next + stashes.length) % stashes.length].hash);
}

/** Identifies what is shown for code reviews; the working tree cannot be reviewed. */
export function reviewKey(): string | undefined {
  const { comparison, selectedHash } = getState();
  if (comparison) return comparison.to === UNCOMMITTED ? undefined : `${comparison.from}..${comparison.to}`;
  return selectedHash && selectedHash !== UNCOMMITTED ? selectedHash : undefined;
}

export function requestContaining(hash: string): void {
  if (!getState().containing.has(hash)) post({ type: 'requestContaining', payload: { hash } });
}

/** Changes the layout and remembers it for the next session. */
export function updateUi(change: Partial<UiState>): void {
  setState({ ui: { ...getState().ui, ...change } });
  clearTimeout(saveUiTimer);
  saveUiTimer = setTimeout(() => post({ type: 'saveUiState', payload: getState().ui }), 500);
}

export function setHiddenRefs(hiddenRefs: Set<string>): void {
  setState({ hiddenRefs });
  restart();
}

export function toggleRemotes(): void {
  setState({ showRemotes: !getState().showRemotes });
  restart();
}

export function closeFileHistory(): void {
  setState({ fileHistoryPath: null });
  restart();
}

export function setZoom(zoom: number): void {
  // Rounded so that repeated steps of 0.1 do not drift.
  setState({ zoom: Math.round(Math.max(0.5, Math.min(2, zoom)) * 100) / 100 });
}

export function setSearch(searchText: string, searchScope: SearchScope): void {
  setState({ searchText, searchScope });
  clearTimeout(fileSearchTimer);
  if (searchScope === 'file' && searchText.trim()) {
    fileSearchTimer = setTimeout(requestFileMatches, FILE_SEARCH_DELAY_MS);
  }
}

function requestFileMatches(): void {
  const { searchText, searchScope } = getState();
  const text = searchText.trim();
  if (searchScope === 'file' && text) {
    post({ type: 'requestFileMatches', payload: { text, query: currentQuery() } });
  }
}
