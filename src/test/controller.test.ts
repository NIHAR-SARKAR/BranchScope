import { beforeEach, describe, expect, it } from 'vitest';
import { UNCOMMITTED, type GitCommit, type GraphSettings, type RepoState, type WebToExtMessage } from '../shared/messages';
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
    controller.handleMessage({ type: 'commits', payload: { requestId: request.requestId, offset: request.offset, commits, hasMore } });

  beforeEach(() => {
    sent = [];
    controller.connect({ postMessage: (m) => sent.push(m) });
    controller.handleMessage({ type: 'settings', payload: settings });
    controller.handleMessage({ type: 'repoInfo', payload: { root: '/repo', repos: [{ root: '/repo', name: 'repo' }] } });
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

  it('ignores answers to outdated requests', () => {
    const outdated = requests()[0];
    controller.setHiddenRefs(new Set(['refs/heads/x']));
    answer(range(0, 3), false, outdated);
    expect(state().commits).toEqual([]);
    expect(requests().at(-1)!.query.hiddenRefs).toEqual(['refs/heads/x']);
  });

  it('keeps the loaded depth on refresh and the file filter while paging', () => {
    controller.handleMessage({ type: 'repoInfo', payload: { root: '/repo', repos: [], filePath: 'a.txt' } });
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
    const detail = { hash: 'h1', parents: [], body: '', committer: '', committerEmail: '', commitDate: '', signature: 'N', stats: { files: 0, insertions: 0, deletions: 0 }, changedFiles: [] };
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
    status: { head: 'h0', branch: 'main', changes: 2, conflicts: 0, ...change },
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
    expect(sent).toMatchObject([{ type: 'requestCommitDetails', payload: { hash: UNCOMMITTED } }]);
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

  it('toggles remote branches', () => {
    controller.handleMessage({ type: 'toggleRemotes' });
    expect(requests().at(-1)!.query.showRemotes).toBe(true);
  });
});
