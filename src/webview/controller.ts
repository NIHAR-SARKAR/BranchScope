import { UNCOMMITTED } from '../shared/messages';
import type {
  ChangedFile,
  DialogValue,
  ExtToWebMessage,
  GitCommit,
  GraphSettings,
  LogFilter,
  LogQuery,
  RebaseStep,
  RepoState,
  UiState,
  WebToExtMessage,
} from '../shared/messages';
import { emptyFilter, emptyForm, initialState, useGraphStore, type CommitForm, type FilterForm, type RebaseDraft } from './store/graphStore';
import { setPalette } from './utils/colorManager';
import { collapseRuns } from './utils/collapse';
import { buildRows, findAncestors, findRelative } from './utils/rows';
import { createMatcher, type SearchScope } from '../shared/search';

// All communication with the extension, and the state changes it causes.

interface VsCodeApi {
  postMessage(message: WebToExtMessage): void;
}

const { getState, setState } = useGraphStore;

const SEARCH_DELAY_MS = 350;
const MAX_VISITED = 100;
const MAX_PAGE = 5000;
export const EXPAND_COMMITS = 50;
const SAVE_DELAY_MS = 500;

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
/** The comparison whose answer is still wanted, as `from..to`. */
let wantedComparison: string | null = null;
let saveUiTimer: ReturnType<typeof setTimeout> | undefined;
let searchTimer: ReturnType<typeof setTimeout> | undefined;
let saveDraftTimer: ReturnType<typeof setTimeout> | undefined;
/** Message suggested by git that was already offered, so that it can be deleted. */
let offeredMessage = '';
/** How the commits being loaded are filtered. */
let requestedLimit: 'list' | 'range' | null = null;
/** The filter of the last request, as text. */
let requestedFilter: string | undefined;
/** Commits looked at so far, and which of them is shown. */
let visited: string[] = [];
let visitedIndex = -1;

export function connect(vscodeApi: VsCodeApi): void {
  api = vscodeApi;
  lastRequestId = 0;
  pendingRequest = null;
  nextOffset = 0;
  settingsApplied = false;
  isFirstState = false;
  seeking = null;
  offeredMessage = '';
  requestedLimit = null;
  visited = [];
  visitedIndex = -1;
  setState(initialState, true);
  post({ type: 'ready' });
}

export function post(message: WebToExtMessage): void {
  api?.postMessage(message);
}

useGraphStore.subscribe((state, previous) => {
  const { commits, repoState, fileHistoryPath, settings, limit } = state;
  if (
    commits === previous.commits &&
    repoState === previous.repoState &&
    fileHistoryPath === previous.fileHistoryPath &&
    settings === previous.settings &&
    limit === previous.limit
  ) {
    if (
      state.rows !== previous.rows ||
      state.revealed !== previous.revealed ||
      state.ui.collapse !== previous.ui.collapse ||
      !state.searchText.trim() !== !previous.searchText.trim()
    ) {
      updateShown();
    }
    return;
  }
  const rows = buildRows({
    commits,
    stashes: repoState?.stashes ?? [],
    status: repoState?.status,
    isLimited: !!fileHistoryPath || !!limit,
    showStashes: settings.showStashes,
    showUncommitted: settings.showUncommittedChanges,
  });
  // This comes back here, and then updates what is shown.
  setState({ rows });
});

/** Rows are only hidden in the plain graph, where nobody is looking for something. */
function updateShown(): void {
  const { rows, ui, revealed, searchText, fileHistoryPath, limit, repoState } = getState();
  if (!ui.collapse || searchText.trim() || fileHistoryPath || limit === 'list') {
    setState({ shown: { rows, runOf: new Map() } });
    return;
  }
  const { head, bisect } = repoState?.status ?? {};
  const keep = [...revealed, head, bisect?.bad, ...(bisect?.good ?? []), ...(bisect?.skipped ?? [])];
  setState({ shown: collapseRuns(rows, new Set(keep.filter((h): h is string => !!h))) });
}

/** The search when it limits the graph to its matches. */
function appliedSearch(): LogFilter['search'] {
  const { searchText, searchScope, searchRegex, searchAll } = getState();
  // Looking through all changes takes too long to highlight matches in the graph.
  if (!searchText.trim() || (!searchAll && searchScope !== 'code') || getSearchError()) return undefined;
  return { text: searchText.trim(), scope: searchScope, isRegex: searchRegex };
}

function currentFilter(): LogFilter | undefined {
  const { filter } = getState();
  const search = appliedSearch();
  const text = (value: string) => value.trim() || undefined;
  const result: LogFilter = {
    search,
    author: text(filter.author),
    since: text(filter.since),
    until: text(filter.until),
    noMerges: filter.noMerges || undefined,
    onlyLabelled: filter.onlyLabelled || undefined,
    from: text(filter.from),
    to: text(filter.to),
  };
  return Object.values(result).some(Boolean) ? result : undefined;
}

function currentQuery(): LogQuery {
  const { hiddenRefs, showRemotes, fileHistoryPath } = getState();
  return { hiddenRefs: [...hiddenRefs], showRemotes, filePath: fileHistoryPath ?? undefined, filter: currentFilter() };
}

/** Whether loaded commits are limited, or will be once they have arrived. */
export function isLimited(): boolean {
  return !!currentFilter();
}

function requestCommits(offset: number, limit: number): void {
  pendingRequest = ++lastRequestId;
  const query = currentQuery();
  const { filter } = query;
  requestedFilter = JSON.stringify(filter);
  if (offset === 0) requestedLimit = !filter ? null : filter.search || filter.author || filter.noMerges || filter.onlyLabelled ? 'list' : 'range';
  setState({ loading: true });
  post({ type: 'requestCommits', payload: { requestId: pendingRequest, offset, limit, query } });
}

/** Loads the first page again, e.g. because a filter changed, and goes to a commit once it is there. */
function restart(target: string | null = null): void {
  seeking = target;
  requestCommits(0, getState().settings.commitLimit);
  requestFileMatches();
}

/** Loads the first page after a list has changed. In the whole graph, the selected commit can be far down. */
function reloadList(): void {
  const { selectedHash, fileHistoryPath } = getState();
  restart(selectedHash === UNCOMMITTED || fileHistoryPath || isLimited() ? null : selectedHash);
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
  const { hasMore, settings, commits } = getState();
  if (pendingRequest !== null || !hasMore) return;
  // Git starts from the top for every page, so whoever goes far back gets larger ones.
  const isGrowing = settings.loadMoreAutomatically && !currentFilter();
  requestCommits(nextOffset, isGrowing ? Math.max(settings.commitLimit, Math.min(MAX_PAGE, commits.length)) : settings.commitLimit);
}

export function handleMessage(message: ExtToWebMessage): void {
  switch (message.type) {
    case 'settings':
      applySettings(message.payload);
      break;

    case 'uiState':
      setState({ ui: { ...initialState.ui, ...message.payload }, tip: message.payload.tipsSeen ? null : 0 });
      break;

    case 'repoInfo': {
      const { root, repos, filePath, draft } = message.payload;
      const changed = root !== getState().root;
      setState({
        root,
        repos,
        fileHistoryPath: filePath ?? null,
        ...(changed ? { hiddenRefs: new Set<string>(), repoState: null, commits: [], hasMore: false, workingTree: null, rebase: null, reflog: null, filter: emptyFilter, searchAll: false, revealed: new Set<string>() } : {}),
      });
      if (changed) {
        offeredMessage = '';
        visited = [];
        visitedIndex = -1;
        resetForm(draft);
      }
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
      setState({ loading: false, hasMore: false, isOutdated: false, error: message.payload.message });
      break;

    case 'commitDetails':
      if (message.payload.hash === getState().selectedHash) setState({ detail: message.payload });
      break;

    case 'workingTree': {
      setState({ workingTree: message.payload });
      const { preparedMessage } = message.payload;
      if (preparedMessage !== offeredMessage) {
        offeredMessage = preparedMessage;
        if (!getState().commitForm.message) updateForm({ message: preparedMessage });
      }
      break;
    }

    case 'committed':
      clearTimeout(saveDraftTimer);
      resetForm();
      break;

    case 'rebasePlan': {
      const plan = message.payload;
      const steps = plan.commits.map(({ hash }): RebaseStep => ({ hash, action: 'pick' }));
      clearSelection();
      setState({ reflog: null, rebase: { plan, steps, autostash: plan.changes > 0, moveBranches: false } });
      break;
    }

    case 'rebaseStarted':
      cancelRebase();
      break;

    case 'dialog': {
      const { id, spec, state } = message.payload;
      const values = Object.fromEntries(spec.fields.map((f) => [f.name, f.value]));
      setState({ dialog: { id, spec, state, values } });
      break;
    }

    case 'dialogState': {
      const { dialog } = getState();
      if (dialog?.id === message.payload.id) setState({ dialog: { ...dialog, state: message.payload.state } });
      break;
    }

    case 'dialogClosed':
      if (getState().dialog?.id === message.payload.id) setState({ dialog: null });
      break;

    case 'comparison':
      if (`${message.payload.from}..${message.payload.to}` !== wantedComparison) break;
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
      const { from, to, isLost } = message.payload;
      if (getState().reflog) closeReflog();
      if (from) {
        clearSelection();
        showComparison(from, to);
      } else {
        selectCommit(to);
      }
      if (isLost) break;
      // The uncommitted changes have no row while there are none.
      if (to !== UNCOMMITTED || getState().rows[0]?.hash === UNCOMMITTED) showInGraph(to);
      break;
    }

    case 'files': {
      const { hash, ...files } = message.payload;
      if (getState().browse?.hash === hash) setState({ browse: { hash, files } });
      break;
    }

    case 'reflog':
      clearSelection();
      setState({ reflog: message.payload, rebase: null });
      break;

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
  if (!settingsApplied || settings.alwaysSignOff !== previous.alwaysSignOff) updateForm({ signOff: settings.alwaysSignOff });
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

function receiveCommits(payload: Extract<ExtToWebMessage, { type: 'commits' }>['payload']): void {
  if (payload.requestId !== pendingRequest) return;
  pendingRequest = null;
  nextOffset = payload.next;
  const previous = getState().rows;

  let commits = payload.commits;
  if (payload.offset > 0) {
    // Pages overlap when commits were added since the previous one was loaded.
    const loaded = getState().commits;
    const known = new Set(loaded.map((c) => c.hash));
    commits = [...loaded, ...commits.filter((c) => !known.has(c.hash))];
  }
  setState({ commits, hasMore: payload.hasMore, loading: false, error: null, limit: requestedLimit, isOutdated: false });
  // A search that has not found anything yet goes on by itself.
  if (payload.hasMore && payload.commits.length === 0) loadMore();

  if (seeking) {
    scrollToCommit(seeking);
    return;
  }
  const { selectedHash, selection, rows } = getState();
  const known = new Set(rows.map((r) => r.hash)).add(UNCOMMITTED);
  // Only what has disappeared is closed. Commits opened from elsewhere, such as the reflog, were never in the graph.
  const wasShown = previous.some((r) => r.hash === selectedHash);
  if (selectedHash && selection.length === 1 && !known.has(selectedHash) && !wasShown) return;
  if (selectedHash && !known.has(selectedHash)) clearSelection();
  else if (selection.some((hash) => !known.has(hash))) setSelection(selection.filter((hash) => known.has(hash)), selectedHash!);
}

function receiveRepoState(repoState: RepoState): void {
  const hadChanges = (getState().repoState?.status.changes ?? 0) > 0;
  setState({ repoState });
  const { settings, selection, fileHistoryPath } = getState();

  if (selection.includes(UNCOMMITTED)) {
    // Stay open when there were no changes to begin with: the last commit can still be amended.
    if (hadChanges && repoState.status.changes === 0) clearSelection();
    // The working tree has no fixed content, so it is read again.
    else if (selection.length === 1) requestDetails(UNCOMMITTED);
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
    if (getState().shown.runOf.has(hash)) reveal([hash]);
    setState({ scrollTarget: { hash } });
  } else if (pendingRequest !== null || getState().hasMore) {
    seeking = hash;
    loadMore();
  }
}

/** Changes the selection and closes what was shown for the previous one. */
function select(selectedHash: string | null, selection: string[]): void {
  wantedComparison = null;
  setState({ selectedHash, selection, ...NOTHING_SHOWN });
}

const NOTHING_SHOWN = { browse: null, detail: null, comparison: null, tag: null, review: null };

export function clearSelection(): void {
  select(null, []);
}

/** Remembers a commit for going back to it. Moving through the graph step by step counts as one visit. */
function visit(hash: string, isStep: boolean): void {
  if (hash === UNCOMMITTED || hash === visited[visitedIndex]) return;
  visited = [...visited.slice(0, isStep ? Math.max(0, visitedIndex) : visitedIndex + 1), hash].slice(-MAX_VISITED);
  visitedIndex = visited.length - 1;
}

/** Goes to the commit looked at before (-1) or after (1) this one. */
export function goToVisited(direction: 1 | -1): void {
  // With nothing open, going back means the last one that was.
  const isClosed = !getState().selectedHash;
  const next = visitedIndex + (isClosed && direction === -1 ? 0 : direction);
  if (!visited[next]) return;
  visitedIndex = next;
  selectCommit(visited[next]);
  setScrollIfShown(visited[next]);
}

function setScrollIfShown(hash: string): void {
  if (getState().rows.some((r) => r.hash === hash)) scrollToCommit(hash);
}

function reveal(hashes: string[]): void {
  setState({ revealed: new Set([...getState().revealed, ...hashes]) });
}

/** Shows collapsed commits, a part of them at a time when there are many. */
export function expandRun(row: GitCommit): void {
  reveal(row.run?.slice(0, EXPAND_COMMITS) ?? []);
}

export function setCollapse(collapse: boolean): void {
  setState({ revealed: new Set() });
  updateUi({ collapse });
  const { selectedHash } = getState();
  if (selectedHash) setScrollIfShown(selectedHash);
}

export function selectCommit(hash: string, isStep = false): void {
  visit(hash, isStep);
  // What was read when the panel was last open may be long out of date.
  if (hash === UNCOMMITTED && getState().selectedHash !== UNCOMMITTED) setState({ workingTree: null });
  select(hash, [hash]);
  requestDetails(hash);
}

/** Shows the details of one row, the comparison of two, or a list of more. */
function setSelection(hashes: string[], last: string): void {
  if (hashes.length < 2) {
    if (hashes.length) selectCommit(hashes[0]);
    else clearSelection();
    return;
  }
  select(last, hashes);
  if (hashes.length === 2) compareCommits(hashes[0], hashes[1]);
}

/** Adds a row to the selection, or removes it. */
export function toggleSelected(hash: string): void {
  const { selection, selectedHash } = getState();
  if (!selection.includes(hash)) {
    setSelection([...selection, hash], hash);
    return;
  }
  const rest = selection.filter((h) => h !== hash);
  setSelection(rest, hash === selectedHash ? rest[rest.length - 1] : selectedHash!);
}

/** Selects all commits between the row selected last and this one. Stashes in between are left out. */
export function selectRange(hash: string): void {
  const { rows, selectedHash } = getState();
  const start = rows.findIndex((r) => r.hash === selectedHash);
  const end = rows.findIndex((r) => r.hash === hash);
  if (start === -1 || start === end) {
    selectCommit(hash);
    return;
  }
  const range = rows.slice(Math.min(start, end), Math.max(start, end) + 1);
  const isEnd = (row: GitCommit) => row.hash === hash || row.hash === selectedHash;
  // The starting point stays the same, so that the range can be adjusted.
  setSelection(range.filter((r) => isEnd(r) || (!r.stash && r.hash !== UNCOMMITTED)).map((r) => r.hash), selectedHash!);
}

/** The selected rows in the order of the graph, newest first. */
export function getSelectedRows(): GitCommit[] {
  const { rows, selection } = getState();
  const selected = new Set(selection);
  return rows.filter((r) => selected.has(r.hash));
}

function requestDetails(hash: string): void {
  if (hash === UNCOMMITTED) {
    post({ type: 'requestWorkingTree' });
    return;
  }
  const isStash = !!getState().rows.find((r) => r.hash === hash)?.stash;
  post({ type: 'requestCommitDetails', payload: { hash, isStash } });
}

/** Selects a row and scrolls to it. */
export function revealCommit(hash: string, isStep = false): void {
  selectCommit(hash, isStep);
  // A filtered list or the reflog stays: the details offer to leave it.
  if (getState().fileHistoryPath || isLimited() || getState().reflog) setScrollIfShown(hash);
  else scrollToCommit(hash);
}

/** Goes to a commit in the graph, leaving a filtered list that does not have it. */
export function showInGraph(hash: string): void {
  if (getState().reflog) setState({ reflog: null });
  const isShown = getState().rows.some((r) => r.hash === hash);
  if (isShown || !(getState().fileHistoryPath || isLimited())) {
    scrollToCommit(hash);
    return;
  }
  setState({ fileHistoryPath: null, filter: emptyFilter, searchText: '' });
  restart(hash);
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
  if (isOlder) showComparison(a, b);
  else showComparison(b, a);
}

function showComparison(from: string, to: string): void {
  wantedComparison = `${from}..${to}`;
  post({ type: 'requestComparison', payload: { from, to } });
}

/** Moves the selection by a number of rows, but not past the first or last one. Without a selection, it starts at the top. */
export function selectAdjacent(offset: number): void {
  const { shown, selectedHash } = getState();
  const rows = shown.rows.filter((r) => !r.run);
  const current = rows.findIndex((r) => r.hash === selectedHash);
  const next = rows[current === -1 ? 0 : Math.max(0, Math.min(rows.length - 1, current + offset))];
  if (next && next.hash !== selectedHash) revealCommit(next.hash, true);
}

/** Moves the selection along the branch. */
export function selectRelative(direction: 'parent' | 'child', alternative: boolean): void {
  const { rows, selectedHash } = getState();
  const next = selectedHash && findRelative(rows, selectedHash, direction, alternative);
  if (next) revealCommit(next, true);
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
  const { comparison, selectedHash, selection } = getState();
  if (comparison) return comparison.to === UNCOMMITTED ? undefined : `${comparison.from}..${comparison.to}`;
  return selection.length === 1 && selectedHash !== UNCOMMITTED ? selectedHash! : undefined;
}

export function requestContaining(hash: string): void {
  if (!getState().containing.has(hash)) post({ type: 'requestContaining', payload: { hash } });
}

/** Changes the layout and remembers it for the next session. */
export function updateUi(change: Partial<UiState>): void {
  setState({ ui: { ...getState().ui, ...change } });
  clearTimeout(saveUiTimer);
  saveUiTimer = setTimeout(() => post({ type: 'saveUiState', payload: getState().ui }), SAVE_DELAY_MS);
}

/** Shows a tip, or closes them for good. */
export function setTip(tip: number | null): void {
  setState({ tip });
  if (tip === null && !getState().ui.tipsSeen) updateUi({ tipsSeen: true });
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
  reloadList();
}

/** Shows the history of a file, or of a folder when the path ends with a slash. */
export function showHistoryOf(path: string): void {
  clearSelection();
  setState({ fileHistoryPath: path, reflog: null });
  restart();
}

export function openFiles(hash: string): void {
  if (getState().selectedHash !== hash || getState().selection.length !== 1) selectCommit(hash);
  setState({ browse: { hash } });
  post({ type: 'requestFiles', payload: { hash } });
}

export function closeFiles(): void {
  setState({ browse: null });
}

export function closeReflog(): void {
  setState({ reflog: null });
}

export function setZoom(zoom: number): void {
  // Rounded so that repeated steps of 0.1 do not drift.
  setState({ zoom: Math.round(Math.max(0.5, Math.min(2, zoom)) * 100) / 100 });
}

/** Why the search cannot be used as a regular expression. */
export function getSearchError(): string | undefined {
  const { searchText, searchScope, searchRegex } = getState();
  // Git has its own rules for searching in code, and reports mistakes itself.
  if (!searchRegex || searchScope === 'code') return undefined;
  try {
    createMatcher(searchText, searchScope, true);
    return undefined;
  } catch (err) {
    return (err as Error).message;
  }
}

type SearchState = { searchText: string; searchScope: SearchScope; searchRegex: boolean; searchAll: boolean };

/** Highlights matches while typing, or limits the graph to them. */
export function updateSearch(change: Partial<SearchState>): void {
  setState(change);
  const { searchText, searchScope } = getState();
  clearTimeout(searchTimer);
  // Emptying the field or pressing a button takes effect at once.
  const delay = change.searchText?.trim() ? SEARCH_DELAY_MS : 0;
  const isOutdated = JSON.stringify(currentFilter()) !== requestedFilter;
  setState({ isOutdated });
  if (isOutdated) searchTimer = setTimeout(reloadList, delay);
  else if (searchScope === 'file' && searchText.trim()) searchTimer = setTimeout(requestFileMatches, delay);
}

export function updateFilter(change: Partial<FilterForm>, isImmediate = false): void {
  setState({ filter: { ...getState().filter, ...change }, showFilter: true, isOutdated: true });
  clearTimeout(searchTimer);
  searchTimer = setTimeout(reloadList, isImmediate ? 0 : SEARCH_DELAY_MS);
}

export function clearFilter(): void {
  updateFilter(emptyFilter, true);
}

function requestFileMatches(): void {
  const { searchText, searchScope, searchAll } = getState();
  const text = searchText.trim();
  if (searchScope === 'file' && text && !searchAll) {
    post({ type: 'requestFileMatches', payload: { text, query: currentQuery() } });
  }
}

// ---- Commit panel ----

export function updateForm(change: Partial<CommitForm>): void {
  const { commitForm, root } = getState();
  setState({ commitForm: { ...commitForm, ...change } });
  if (change.message === undefined || !root) return;
  clearTimeout(saveDraftTimer);
  saveDraftTimer = setTimeout(() => {
    // Written for the repository it was typed in, even if another one is shown by now.
    post({ type: 'saveDraft', payload: { root, message: change.message! } });
  }, SAVE_DELAY_MS);
}

function resetForm(message = ''): void {
  setState({ commitForm: { ...emptyForm, message, signOff: getState().settings.alwaysSignOff } });
}

/** Offers the last commit's message when nothing has been written yet, and takes it back again. */
export function setAmend(amend: boolean): void {
  const { commitForm, workingTree } = getState();
  const last = workingTree?.headMessage ?? '';
  if (amend && !commitForm.message.trim()) updateForm({ amend, message: last });
  else if (!amend && commitForm.message === last) updateForm({ amend, message: '' });
  else updateForm({ amend });
}

/** Moves files between the lists right away; the extension's answer then replaces the guess. */
export function setStaged(files: ChangedFile[], staged: boolean): void {
  const { workingTree } = getState();
  if (!workingTree || files.length === 0) return;
  const paths = new Set(files.map((f) => f.path));
  const moved = files.map((f): ChangedFile => ({ ...f, status: staged && f.status === 'U' ? 'A' : !staged && f.status === 'A' ? 'U' : f.status }));
  const without = (list: ChangedFile[]) => list.filter((f) => !paths.has(f.path));
  const joined = (list: ChangedFile[]) => [...without(list), ...moved].sort((a, b) => a.path.localeCompare(b.path));
  setState({
    workingTree: {
      ...workingTree,
      staged: staged ? joined(workingTree.staged) : without(workingTree.staged),
      unstaged: staged ? without(workingTree.unstaged) : joined(workingTree.unstaged),
    },
  });
  post({ type: staged ? 'stage' : 'unstage', payload: { files } });
}

/** What the commit button would do right now, or undefined when nothing can be committed. */
export function getCommitPlan(): { label: string; stage: ChangedFile[] } | undefined {
  const { workingTree, commitForm, repoState } = getState();
  if (!workingTree || workingTree.conflicts.length > 0) return undefined;
  const { staged, unstaged } = workingTree;
  if (commitForm.amend) return { label: 'Amend', stage: [] };
  if (staged.length > 0) return { label: `Commit (${staged.length})`, stage: [] };
  // A merge can be concluded even if it changes nothing.
  if (repoState?.status.operation === 'merge') return { label: 'Commit Merge', stage: [] };
  return unstaged.length > 0 ? { label: `Commit All (${unstaged.length})`, stage: unstaged } : undefined;
}

export function commit(push: boolean): void {
  const plan = getCommitPlan();
  const { commitForm } = getState();
  const message = commitForm.message.trim();
  if (!plan || !message) return;
  const options = {
    message,
    amend: commitForm.amend,
    signOff: commitForm.signOff,
    newBranch: commitForm.newBranch.trim() || undefined,
    author: commitForm.author.trim() || undefined,
    date: commitForm.date || undefined,
  };
  post({ type: 'commit', payload: { options, stage: plan.stage, push } });
}

// ---- Dialogs ----

export function setDialogValue(name: string, value: DialogValue): void {
  const { dialog } = getState();
  if (!dialog) return;
  const values = { ...dialog.values, [name]: value };
  setState({ dialog: { ...dialog, values } });
  post({ type: 'dialogChanged', payload: { id: dialog.id, values } });
}

export function answerDialog(confirmed: boolean): void {
  const { dialog } = getState();
  if (!dialog) return;
  const { id, values } = dialog;
  post(confirmed ? { type: 'dialogConfirmed', payload: { id, values } } : { type: 'dialogCancelled', payload: { id } });
}

// ---- Interactive rebase ----

export function updateRebase(change: Partial<RebaseDraft>): void {
  const { rebase } = getState();
  if (rebase) setState({ rebase: { ...rebase, ...change } });
}

export function updateRebaseStep(hash: string, change: Partial<RebaseStep>): void {
  const steps = getState().rebase?.steps ?? [];
  updateRebase({ steps: steps.map((s) => (s.hash === hash ? { ...s, ...change } : s)) });
}

export function moveRebaseStep(from: number, to: number): void {
  const steps = [...(getState().rebase?.steps ?? [])];
  steps.splice(to, 0, ...steps.splice(from, 1));
  updateRebase({ steps });
}

export function cancelRebase(): void {
  setState({ rebase: null });
}

export function startRebase(): void {
  const { rebase } = getState();
  if (rebase) post({ type: 'startRebase', payload: rebase });
}

/** Loaded commits that belong to the checked-out branch. */
export function isOnCurrentBranch(hashes: string[]): boolean {
  const { rows, repoState } = getState();
  const head = repoState?.status.head;
  if (!head) return false;
  const ancestors = findAncestors(rows, head);
  return hashes.every((hash) => ancestors.has(hash));
}
