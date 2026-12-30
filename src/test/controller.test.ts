import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { UNCOMMITTED, type ChangedFile, type GitCommit, type GraphSettings, type RepoState, type WebToExtMessage, type WorkingTree } from '../shared/messages';
import type { MenuItem } from '../webview/components/ContextMenu';
import { rowMenu } from '../webview/components/menus';
import * as controller from '../webview/controller';
import { initialState, useGraphStore } from '../webview/store/graphStore';

const settings: GraphSettings = { ...initialState.settings, showRemoteBranches: false, dateFormat: 'iso', graphStyle: 'angular', commitLimit: 100, zoomLevel: 1.5 };

const commit = (n: number): GitCommit => ({
  hash: `h${n}`, shortHash: `h${n}`, parents: [`h${n + 1}`], message: `m${n}`, author: 'A', email: 'a@x', date: '', commitDate: '', refs: [],
});
const range = (from: number, to: number) => Array.from({ length: to - from }, (_, i) => commit(from + i));

describe('webview controller', () => {
  let sent: WebToExtMessage[];
  const state = () => useGraphStore.getState();
  const requests = () => sent.flatMap((m) => (m.type === 'requestCommits' ? [m.payload] : []));
  const answer = (commits: GitCommit[], hasMore: boolean, request = requests().at(-1)!) =>
    controller.handleMessage({ type: 'commits', payload: { requestId: request.requestId, offset: request.offset, commits, hasMore, next: request.offset + commits.length } });

  beforeEach(() => {
    sent = [];
    controller.connect({ postMessage: (m) => sent.push(m) });
    controller.handleMessage({ type: 'settings', payload: settings });
    controller.handleMessage({ type: 'repoInfo', payload: { root: '/repo', repos: [{ root: '/repo', name: 'repo' }], draft: 'half a message' } });
  });

  it('applies the settings to the first request', () => {
    expect(requests()).toHaveLength(1);
    expect(requests()[0]).toMatchObject({ offset: 0, limit: 100, query: { showRemotes: false } });
    expect(state()).toMatchObject({ zoom: 1.5, showRemotes: false });
  });

  it('loads each page once and stops at the end of history', () => {
    answer(range(0, 100), true);
    controller.loadMore();
    controller.loadMore();
    expect(requests()).toHaveLength(2);
    expect(requests()[1].offset).toBe(100);
    answer(range(100, 150), false);
    expect(state().commits.map((c) => c.hash)).toEqual(range(0, 150).map((c) => c.hash));
    controller.loadMore();
    expect(requests()).toHaveLength(2);
  });

  it('drops commits that appear on two pages', () => {
    answer(range(0, 100), true);
    controller.loadMore();
    answer(range(99, 199), true);
    expect(state().commits).toHaveLength(199);
    controller.loadMore();
    expect(requests().at(-1)!.offset).toBe(200);
  });

  it('loads larger pages the further back it goes', () => {
    answer(range(0, 100), true);
    controller.loadMore();
    answer(range(100, 200), true);
    controller.loadMore();
    expect(requests().at(-1)).toMatchObject({ offset: 200, limit: 200 });
    answer(range(200, 9000), true);
    controller.loadMore();
    expect(requests().at(-1)).toMatchObject({ offset: 9000, limit: 5000 });
  });

  it('starts at the top with the keyboard, and stops at both ends', () => {
    answer(range(0, 5), false);
    controller.selectAdjacent(0);
    expect(state().selectedHash).toBe('h0');
    controller.selectAdjacent(-1);
    expect(state().selectedHash).toBe('h0');
    controller.selectAdjacent(3);
    expect(state().selectedHash).toBe('h3');
    controller.selectAdjacent(Infinity);
    expect(state().selectedHash).toBe('h4');
    controller.selectAdjacent(-Infinity);
    expect(state().selectedHash).toBe('h0');
  });

  it('shows the tips until they were closed once', () => {
    vi.useFakeTimers();
    try {
      expect(state().tip).toBeNull();
      controller.handleMessage({ type: 'uiState', payload: {} });
      expect(state().tip).toBe(0);
      controller.setTip(null);
      vi.runAllTimers();
      expect(sent.at(-1)).toMatchObject({ type: 'saveUiState', payload: { tipsSeen: true } });
      controller.handleMessage({ type: 'uiState', payload: { tipsSeen: true } });
      expect(state().tip).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it('keeps the menu of a commit short', () => {
    controller.handleMessage({ type: 'repoState', payload: { root: '/repo', branches: [], remotes: ['origin'], stashes: [], status: { head: 'h0', branch: 'main', changes: 1, staged: 1, conflicts: 0 } } });
    answer(range(0, 5), false);
    const labels = (items: MenuItem[]) => items.flatMap((i) => (i === 'separator' ? [] : [i.label]));
    const menu = rowMenu(state().rows.find((r) => r.hash === 'h2')!);
    expect(labels(menu)).toEqual(['Checkout…', 'Create Branch…', 'Add Tag…', 'Revert…', 'Reset Current Branch to Here…', 'Edit History', 'Browse Files at This Commit', 'Compare', 'More', 'Copy Hash']);
    const inside = (label: string) => labels(menu.flatMap((i) => (i !== 'separator' && 'items' in i && i.label === label ? i.items : [])));
    expect(inside('Edit History')).toEqual(['Reword…', 'Add Staged Changes to This Commit', 'Interactive Rebase from Here…', 'Drop Commit…']);
    expect(inside('More')).toEqual(['View All Changes as Text', 'Create Patch…', 'Find What Broke since Then (Bisect)…', 'View on Remote']);
  });

  it('ignores answers to outdated requests', () => {
    const outdated = requests()[0];
    controller.setHiddenRefs(new Set(['refs/heads/x']));
    answer(range(0, 3), false, outdated);
    expect(state().commits).toEqual([]);
    expect(requests().at(-1)!.query.hiddenRefs).toEqual(['refs/heads/x']);
  });

  it('keeps the loaded depth on refresh and the file filter while paging', () => {
    controller.handleMessage({ type: 'repoInfo', payload: { root: '/repo', repos: [], filePath: 'a.txt', draft: '' } });
    answer(range(0, 100), true);
    controller.loadMore();
    expect(requests().at(-1)!.query.filePath).toBe('a.txt');
    answer(range(100, 200), true);
    controller.handleMessage({ type: 'reload' });
    expect(requests().at(-1)!).toMatchObject({ offset: 0, limit: 200, query: { filePath: 'a.txt' } });
  });

  it('does not retry a failed request forever', () => {
    answer(range(0, 100), true);
    controller.loadMore();
    controller.handleMessage({ type: 'commitsFailed', payload: { requestId: requests().at(-1)!.requestId, message: 'broken' } });
    controller.loadMore();
    expect(requests()).toHaveLength(2);
    expect(state().error).toBe('broken');
  });

  it('ignores details of a commit that is no longer selected', () => {
    answer(range(0, 3), false);
    controller.selectCommit('h1');
    controller.selectCommit('h2');
    const detail = { hash: 'h1', parents: [], message: '', author: '', email: '', date: '', body: '', committer: '', committerEmail: '', commitDate: '', signature: 'N', stats: { files: 0, insertions: 0, deletions: 0 }, changedFiles: [] };
    controller.handleMessage({ type: 'commitDetails', payload: detail });
    expect(state().detail).toBeNull();
  });

  it('compares from the older to the newer commit', () => {
    answer(range(0, 5), false);
    controller.compareCommits('h1', 'h4');
    controller.compareCommits('h4', 'h1');
    expect(sent.slice(-2).map((m) => 'payload' in m && m.payload)).toEqual([{ from: 'h4', to: 'h1' }, { from: 'h4', to: 'h1' }]);
  });

  it('treats commits that are not loaded as older when comparing', () => {
    answer(range(0, 5), true);
    controller.compareCommits('h5', 'h4');
    expect(sent.at(-1)).toMatchObject({ payload: { from: 'h5', to: 'h4' } });
  });

  const repoState = (change: Partial<RepoState['status']> = {}): RepoState => ({
    root: '/repo',
    remotes: ['origin'],
    branches: [
      { fullName: 'refs/heads/main', name: 'main', type: 'head', hash: 'h0', current: true, upstream: 'origin/main', ahead: 0, behind: 0 },
      { fullName: 'refs/heads/x', name: 'x', type: 'head', hash: 'h1', current: false, ahead: 0, behind: 0 },
      { fullName: 'refs/remotes/origin/main', name: 'main', remote: 'origin', type: 'remote', hash: 'h0', current: false, ahead: 0, behind: 0 },
    ],
    stashes: [{ index: 0, name: 'stash@{0}', hash: 's0', base: 'h1', message: 'wip', date: '' }],
    status: { head: 'h0', branch: 'main', changes: 2, staged: 0, conflicts: 0, ...change },
  });

  it('shows uncommitted changes and stashes between the commits', () => {
    answer(range(0, 3), false);
    controller.handleMessage({ type: 'repoState', payload: repoState() });
    expect(state().rows.map((r) => r.hash)).toEqual([UNCOMMITTED, 'h0', 's0', 'h1', 'h2']);
    controller.selectCommit('s0');
    expect(sent.at(-1)).toMatchObject({ payload: { hash: 's0', isStash: true } });
  });

  it('updates the details of uncommitted changes, and closes them when there are none left', () => {
    answer(range(0, 3), false);
    controller.handleMessage({ type: 'repoState', payload: repoState() });
    controller.selectCommit(UNCOMMITTED);
    sent.length = 0;
    controller.handleMessage({ type: 'repoState', payload: repoState({ changes: 1 }) });
    expect(sent).toMatchObject([{ type: 'requestWorkingTree' }]);
    controller.handleMessage({ type: 'repoState', payload: repoState({ changes: 0 }) });
    expect(state().selectedHash).toBeNull();
  });

  it('can start with the current branch only', () => {
    controller.handleMessage({ type: 'settings', payload: { ...settings, showCurrentBranchOnly: true } });
    controller.handleMessage({ type: 'repoState', payload: repoState() });
    expect([...state().hiddenRefs]).toEqual(['refs/heads/x']);
    controller.setHiddenRefs(new Set());
    controller.handleMessage({ type: 'repoState', payload: repoState() });
    expect(state().hiddenRefs.size).toBe(0);
  });

  it('loads history until the commit to scroll to is found', () => {
    controller.scrollToCommit('h150');
    answer(range(0, 100), true);
    expect(requests()).toHaveLength(2);
    expect(state().scrollTarget).toBeNull();
    answer(range(100, 200), true);
    expect(state().scrollTarget).toEqual({ hash: 'h150' });
    expect(requests()).toHaveLength(2);
  });

  it('shows review progress only for what is open', () => {
    answer(range(0, 3), false);
    controller.selectCommit('h1');
    controller.handleMessage({ type: 'review', payload: { key: 'h2', remaining: ['a'] } });
    expect(state().review).toBeNull();
    controller.handleMessage({ type: 'review', payload: { key: 'h1', remaining: ['a'] } });
    expect([...state().review!.remaining]).toEqual(['a']);
  });

  const select = (first: string, ...others: string[]) => {
    controller.selectCommit(first);
    others.forEach(controller.toggleSelected);
  };
  const comparison = (from: string, to: string) =>
    controller.handleMessage({ type: 'comparison', payload: { from, to, stats: { files: 0, insertions: 0, deletions: 0 }, files: [] } });

  it('compares two selected commits, and lists more', () => {
    answer(range(0, 5), false);
    select('h1', 'h3');
    expect(sent.at(-1)).toMatchObject({ type: 'requestComparison', payload: { from: 'h3', to: 'h1' } });
    controller.toggleSelected('h4');
    // The answer arrives too late: three commits are selected by now.
    comparison('h3', 'h1');
    expect(state().comparison).toBeNull();
    expect(controller.getSelectedRows().map((r) => r.hash)).toEqual(['h1', 'h3', 'h4']);
    controller.compareCommits('h4', 'h1');
    comparison('h4', 'h1');
    expect(state().comparison).toMatchObject({ from: 'h4', to: 'h1' });
    controller.toggleSelected('h4');
    controller.toggleSelected('h3');
    expect(state()).toMatchObject({ selectedHash: 'h1', selection: ['h1'], comparison: null });
  });

  it('selects a range that can be adjusted, without the stashes in between', () => {
    answer(range(0, 5), false);
    controller.handleMessage({ type: 'repoState', payload: repoState() });
    controller.selectCommit('h3');
    controller.selectRange('h0');
    expect(state().selection).toEqual(['h0', 'h1', 'h2', 'h3']);
    controller.selectRange('h4');
    expect(state().selection).toEqual(['h3', 'h4']);
  });

  it('forgets selected commits that no longer exist', () => {
    answer(range(0, 5), false);
    select('h0', 'h1', 'h2');
    controller.refresh();
    answer(range(1, 5), false);
    expect(state().selection).toEqual(['h1', 'h2']);
    controller.refresh();
    answer(range(3, 5), false);
    expect(state().selection).toEqual([]);
  });

  const file = (path: string, status: ChangedFile['status'] = 'M'): ChangedFile => ({ path, status, insertions: 1, deletions: 0 });
  const workingTree = (change: Partial<WorkingTree> = {}) =>
    controller.handleMessage({
      type: 'workingTree',
      payload: { staged: [], unstaged: [file('a'), file('new', 'U')], conflicts: [], ours: '', theirs: '', headMessage: 'last', preparedMessage: '', recentMessages: [], ...change },
    });

  it('restores the message that was being written', () => {
    expect(state().commitForm.message).toBe('half a message');
  });

  it('moves files between the lists before git has answered', () => {
    workingTree();
    controller.setStaged(state().workingTree!.unstaged, true);
    expect(state().workingTree).toMatchObject({ staged: [{ path: 'a', status: 'M' }, { path: 'new', status: 'A' }], unstaged: [] });
    controller.setStaged([state().workingTree!.staged[1]], false);
    expect(state().workingTree).toMatchObject({ staged: [{ path: 'a' }], unstaged: [{ path: 'new', status: 'U' }] });
    expect(sent.slice(-2).map((m) => m.type)).toEqual(['stage', 'unstage']);
  });

  it('commits what is staged, or everything when nothing is', () => {
    controller.updateForm({ message: ' Fix ' });
    expect(controller.getCommitPlan()).toBeUndefined();
    workingTree();
    controller.commit(false);
    expect(sent.at(-1)).toMatchObject({ type: 'commit', payload: { options: { message: 'Fix' }, stage: [{ path: 'a' }, { path: 'new' }], push: false } });
    workingTree({ staged: [file('b')] });
    controller.commit(true);
    expect(sent.at(-1)).toMatchObject({ payload: { stage: [], push: true } });
    workingTree({ staged: [file('b')], conflicts: [{ path: 'c', oursDeleted: false, theirsDeleted: false }] });
    sent.length = 0;
    controller.commit(false);
    expect(sent).toEqual([]);
    controller.handleMessage({ type: 'committed' });
    expect(state().commitForm.message).toBe('');
  });

  it('offers the last message when amending, and takes it back', () => {
    workingTree();
    controller.setAmend(true);
    expect(state().commitForm.message).toBe('half a message');
    controller.updateForm({ message: '', amend: false });
    controller.setAmend(true);
    expect(state().commitForm.message).toBe('last');
    expect(controller.getCommitPlan()).toEqual({ label: 'Amend', stage: [] });
    controller.setAmend(false);
    expect(state().commitForm.message).toBe('');
  });

  it("offers git's message once, and never replaces what was written", () => {
    workingTree({ preparedMessage: 'Merge x' });
    expect(state().commitForm.message).toBe('half a message');
    controller.updateForm({ message: '' });
    workingTree({ preparedMessage: 'Merge x' });
    expect(state().commitForm.message).toBe('');
    workingTree({ preparedMessage: 'Merge y' });
    expect(state().commitForm.message).toBe('Merge y');
  });

  it('lets the last commit be amended when nothing has changed', () => {
    answer(range(0, 3), false);
    controller.handleMessage({ type: 'repoState', payload: repoState({ changes: 0 }) });
    controller.selectCommit(UNCOMMITTED);
    controller.handleMessage({ type: 'repoState', payload: repoState({ changes: 0 }) });
    expect(state().selectedHash).toBe(UNCOMMITTED);
  });

  it('answers the dialog that is open', () => {
    const spec = { title: 'T', action: 'Go', fields: [{ kind: 'check' as const, name: 'force', label: 'F', value: false }] };
    controller.handleMessage({ type: 'dialog', payload: { id: 7, spec, state: {} } });
    controller.setDialogValue('force', true);
    expect(sent.at(-1)).toEqual({ type: 'dialogChanged', payload: { id: 7, values: { force: true } } });
    controller.handleMessage({ type: 'dialogState', payload: { id: 6, state: { warning: 'other' } } });
    expect(state().dialog!.state).toEqual({});
    controller.answerDialog(true);
    expect(sent.at(-1)).toEqual({ type: 'dialogConfirmed', payload: { id: 7, values: { force: true } } });
    controller.handleMessage({ type: 'dialogClosed', payload: { id: 7 } });
    expect(state().dialog).toBeNull();
  });

  it('edits the steps of a rebase, and closes the editor only when it has started', () => {
    const commits = ['a', 'b', 'c'].map((hash) => ({ hash, shortHash: hash, author: '', date: '', message: hash, branches: [] }));
    const plan = { base: 'x', name: 'x', head: 'c', branch: 'main', commits, pushed: 0, changes: 1, canMoveBranches: false };
    controller.handleMessage({ type: 'rebasePlan', payload: plan });
    controller.updateRebaseStep('b', { action: 'reword', message: 'B' });
    controller.moveRebaseStep(2, 0);
    controller.startRebase();
    const steps = [{ hash: 'c', action: 'pick' }, { hash: 'a', action: 'pick' }, { hash: 'b', action: 'reword', message: 'B' }];
    expect(sent.at(-1)).toEqual({ type: 'startRebase', payload: { plan, steps, autostash: true, moveBranches: false } });
    expect(state().rebase).not.toBeNull();
    controller.handleMessage({ type: 'rebaseStarted' });
    expect(state().rebase).toBeNull();
  });

  it('does not show an outdated list of changes when the commit panel is opened again', () => {
    const file = { path: 'a.txt', status: 'M' as const, insertions: 1, deletions: 0 };
    const tree = { staged: [file], unstaged: [], conflicts: [], ours: '', theirs: '', headMessage: '', preparedMessage: '', recentMessages: [] };
    controller.selectCommit(UNCOMMITTED);
    controller.handleMessage({ type: 'workingTree', payload: tree });
    // Selecting it again while it is open must not make it flicker.
    controller.selectCommit(UNCOMMITTED);
    expect(state().workingTree).toEqual(tree);
    controller.selectCommit('h1');
    controller.selectCommit(UNCOMMITTED);
    expect(state().workingTree).toBeNull();
  });

  it('knows which commits belong to the current branch', () => {
    answer(range(0, 4), false);
    controller.handleMessage({ type: 'repoState', payload: { ...repoState({ head: 'h1' }), stashes: [] } });
    expect(controller.isOnCurrentBranch(['h1', 'h3'])).toBe(true);
    expect(controller.isOnCurrentBranch(['h0', 'h3'])).toBe(false);
  });

  describe('searching and filtering', () => {
    beforeEach(() => {
      vi.useFakeTimers();
      answer(range(0, 100), true);
    });
    afterEach(() => void vi.useRealTimers());

    it('only asks git when the whole history or code is searched', () => {
      controller.updateSearch({ searchText: 'm1' });
      vi.runAllTimers();
      expect(requests()).toHaveLength(1);
      controller.updateSearch({ searchAll: true });
      vi.runAllTimers();
      expect(requests()).toHaveLength(2);
      expect(requests()[1].query.filter).toMatchObject({ search: { text: 'm1', scope: 'all', isRegex: false } });
      controller.updateSearch({ searchAll: false });
      vi.runAllTimers();
      expect(requests()[2].query.filter).toBeUndefined();
      controller.updateSearch({ searchScope: 'code' });
      vi.runAllTimers();
      expect(requests()[3].query.filter).toMatchObject({ search: { scope: 'code' } });
    });

    it('still searches after quick changes, and says when the list is outdated', () => {
      controller.updateSearch({ searchAll: true, searchText: 'x' });
      controller.updateSearch({ searchText: 'xy' });
      controller.updateSearch({ searchText: 'xy ' });
      expect(state().isOutdated).toBe(true);
      vi.runAllTimers();
      expect(requests()).toHaveLength(2);
      expect(requests()[1].query.filter?.search?.text).toBe('xy');
      answer([], false);
      expect(state().isOutdated).toBe(false);
    });

    it('goes on by itself until something is found, and continues where the search stopped', () => {
      controller.updateSearch({ searchAll: true, searchText: 'x' });
      vi.runAllTimers();
      const page = (commits: GitCommit[], next: number) =>
        controller.handleMessage({ type: 'commits', payload: { requestId: requests().at(-1)!.requestId, offset: requests().at(-1)!.offset, commits, hasMore: true, next } });
      page([], 5000);
      expect(requests().at(-1)!.offset).toBe(5000);
      page([commit(7)], 10000);
      expect(requests().at(-1)!.offset).toBe(5000);
      expect(state()).toMatchObject({ limit: 'list', rows: [{ hash: 'h7' }] });
    });

    it('does not search with an unfinished regular expression', () => {
      controller.updateSearch({ searchAll: true, searchRegex: true, searchText: '(a' });
      vi.runAllTimers();
      expect(controller.getSearchError()).toBeDefined();
      expect(requests()).toHaveLength(1);
      controller.updateSearch({ searchText: '(a)' });
      vi.runAllTimers();
      expect(requests()).toHaveLength(2);
    });

    it('finds the selected commit again when a filter is removed', () => {
      controller.updateFilter({ author: 'A' });
      vi.runAllTimers();
      answer([commit(150)], false);
      controller.selectCommit('h150');
      controller.clearFilter();
      vi.runAllTimers();
      answer(range(0, 100), true);
      expect(state().selectedHash).toBe('h150');
      answer(range(100, 200), true);
      expect(state().scrollTarget).toEqual({ hash: 'h150' });
    });

    it('leaves a list that does not contain the commit to show', () => {
      controller.updateFilter({ noMerges: true }, true);
      vi.runAllTimers();
      answer([commit(5)], false);
      controller.revealCommit('h9');
      expect(state().filter.noMerges).toBe(true);
      controller.handleMessage({ type: 'open', payload: { to: 'h9' } });
      expect(requests().at(-1)!.query.filter).toBeUndefined();
      answer(range(0, 100), true);
      expect(state()).toMatchObject({ limit: null, scrollTarget: { hash: 'h9' } });
    });

    it('keeps a lost commit open without looking for it', () => {
      controller.handleMessage({ type: 'open', payload: { to: 'gone', isLost: true } });
      expect(requests()).toHaveLength(1);
      controller.refresh();
      answer(range(0, 100), true);
      expect(state().selectedHash).toBe('gone');
    });
  });

  it('goes back and forth between visited commits', () => {
    answer(range(0, 9), false);
    controller.selectCommit('h1');
    controller.selectCommit('h5');
    controller.selectAdjacent(1);
    controller.selectAdjacent(1);
    controller.goToVisited(-1);
    expect(state().selectedHash).toBe('h1');
    controller.goToVisited(-1);
    expect(state().selectedHash).toBe('h1');
    controller.goToVisited(1);
    expect(state().selectedHash).toBe('h7');
    controller.clearSelection();
    controller.goToVisited(-1);
    expect(state().selectedHash).toBe('h7');
    controller.goToVisited(-1);
    controller.selectCommit('h3');
    controller.goToVisited(1);
    expect(state().selectedHash).toBe('h3');
  });

  it('collapses plain commits, and shows them again when one is needed', () => {
    answer(range(0, 9), false);
    controller.handleMessage({ type: 'repoState', payload: { ...repoState({ changes: 0 }), stashes: [] } });
    const shown = () => state().shown.rows.map((r) => r.hash);
    controller.setCollapse(true);
    expect(shown()).toEqual(['h0', 'run:h1']);
    expect(state().rows).toHaveLength(9);
    controller.updateSearch({ searchText: 'm4' });
    expect(shown()).toHaveLength(9);
    controller.updateSearch({ searchText: '' });
    expect(shown()).toHaveLength(2);
    controller.revealCommit('h4');
    expect(shown()).toEqual(['h0', 'run:h1', 'h4', 'run:h5']);
    expect(state().scrollTarget).toEqual({ hash: 'h4' });
    controller.expandRun(state().shown.rows[1]);
    expect(shown()).toEqual(['h0', 'h1', 'h2', 'h3', 'h4', 'run:h5']);
    // Collapsing again keeps only the selected commit.
    controller.setCollapse(true);
    expect(shown()).toEqual(['h0', 'run:h1', 'h4', 'run:h5']);
    controller.setCollapse(false);
    expect(shown()).toHaveLength(9);
  });

  it('ignores the files of a commit that is no longer open', () => {
    answer(range(0, 3), false);
    controller.openFiles('h1');
    controller.selectCommit('h2');
    controller.handleMessage({ type: 'files', payload: { hash: 'h1', paths: ['a'], submodules: [] } });
    expect(state().browse).toBeNull();
    controller.openFiles('h2');
    controller.handleMessage({ type: 'files', payload: { hash: 'h2', paths: ['a'], submodules: [] } });
    expect(state().browse).toEqual({ hash: 'h2', files: { paths: ['a'], submodules: [] } });
  });

  it('toggles remote branches', () => {
    controller.handleMessage({ type: 'toggleRemotes' });
    expect(requests().at(-1)!.query.showRemotes).toBe(true);
  });
});
