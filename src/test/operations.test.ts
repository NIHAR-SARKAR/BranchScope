import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Operations } from '../operations';
import { refNameError } from '../operations/runner';
import { UNCOMMITTED } from '../shared/messages';
import { FakeHost, MemoryStorage } from './fakeHost';
import { TestRepo } from './testRepo';
import { resetPrompts, shown } from './vscodeStub';

describe('operations', () => {
  let repo: TestRepo;
  let operations: Operations;
  let base: string;
  let host: FakeHost;

  beforeEach(() => {
    repo = new TestRepo();
    base = repo.commit('a.txt', 'base\n', 'base');
    host = new FakeHost();
    operations = new Operations(repo.client, host, new MemoryStorage());
    resetPrompts();
  });
  afterEach(() => repo.dispose());

  it('resets hard only after confirmation, and warns about uncommitted work', async () => {
    repo.write('a.txt', 'precious\n');
    await operations.handle({ type: 'reset', payload: { hash: base } });
    expect(repo.read('a.txt')).toBe('precious\n');
    host.answer({ mode: 'hard' });
    await operations.handle({ type: 'reset', payload: { hash: base } });
    expect(host.states.at(-1)).toMatchObject({ command: `git reset --hard ${base.slice(0, 7)} --`, warning: 'Your 1 uncommitted change will be permanently lost.' });
    expect(repo.read('a.txt')).toBe('base\n');
    expect(host.refreshes).toBe(1);
  });

  it('drops a stash only after confirmation', async () => {
    repo.write('a.txt', 'stashed\n');
    repo.git('stash');
    const [stash] = await repo.client.getStashes();
    await operations.handle({ type: 'stashDrop', payload: { stash } });
    expect(await repo.client.getStashes()).toHaveLength(1);
    resetPrompts('Drop Stash');
    await operations.handle({ type: 'stashDrop', payload: { stash } });
    expect(await repo.client.getStashes()).toHaveLength(0);
  });

  it('creates a tag only with a valid name', async () => {
    await operations.tagsAndStashes.addTag('HEAD');
    host.answer({ name: 'not valid' });
    await operations.tagsAndStashes.addTag('HEAD');
    expect(repo.git('tag')).toBe('');
    host.answer({ name: 'light' }, { name: 'v1', message: 'First\n\nnotes' });
    await operations.tagsAndStashes.addTag('HEAD');
    await operations.tagsAndStashes.addTag('HEAD');
    expect(repo.git('for-each-ref', '--format=%(refname:short) %(objecttype)', 'refs/tags')).toBe('light commit\nv1 tag');
  });

  it('offers the branch before a detached HEAD when checking out a commit', async () => {
    repo.git('branch', 'topic');
    await operations.handle({ type: 'checkoutCommit', payload: { hash: base } });
    expect(await repo.client.getCurrentBranch()).toBe('main');
    resetPrompts('topic');
    await operations.handle({ type: 'checkoutCommit', payload: { hash: base } });
    expect(await repo.client.getCurrentBranch()).toBe('topic');
  });

  it('asks again before deleting an unmerged branch', async () => {
    repo.git('checkout', '-qb', 'topic');
    repo.commit('b.txt', 'b', 'only here');
    repo.git('checkout', '-q', 'main');
    resetPrompts('Delete Branch');
    await operations.handle({ type: 'deleteBranch', payload: { name: 'topic' } });
    expect(repo.git('branch', '--list', 'topic')).not.toBe('');
    resetPrompts('Delete Branch', 'Delete Anyway');
    await operations.handle({ type: 'deleteBranch', payload: { name: 'topic' } });
    expect(repo.git('branch', '--list', 'topic')).toBe('');
  });

  it('merges or rebases a branch dropped onto another one', async () => {
    repo.git('checkout', '-qb', 'topic');
    repo.commit('b.txt', 'b', 'topic work');
    repo.git('checkout', '-q', 'main');
    repo.commit('c.txt', 'c', 'main work');
    const ref = (name: string) => ({ fullName: `refs/heads/${name}`, name, type: 'head' as const });
    const payload = { source: ref('topic'), target: ref('main') };
    await operations.handle({ type: 'combineBranches', payload });
    expect(host.refreshes).toBe(0);
    resetPrompts('Rebase topic onto main');
    await operations.handle({ type: 'combineBranches', payload });
    expect(repo.git('log', '--format=%s', 'topic')).toBe('topic work\nmain work\nbase');
    resetPrompts('Merge topic into main');
    await operations.handle({ type: 'combineBranches', payload });
    expect(await repo.client.getCurrentBranch()).toBe('main');
    expect(repo.git('log', '-1', '--format=%s', 'main')).toBe('topic work');
  });

  it('discards and deletes files only after confirmation', async () => {
    repo.write('a.txt', 'precious');
    repo.write('new.txt', 'precious');
    await operations.handle({ type: 'discardChanges' });
    await operations.handle({ type: 'cleanUntracked' });
    await operations.handle({ type: 'dropCommit', payload: { hash: base } });
    await operations.handle({ type: 'discardFiles', payload: { files: (await repo.client.getWorkingTree()).unstaged } });
    expect([repo.read('a.txt'), repo.read('new.txt')]).toEqual(['precious', 'precious']);
    expect(shown).toHaveLength(3);
    expect(host.states).toMatchObject([{ list: ['new.txt'], warning: expect.stringContaining('1 item') }]);
  });

  it('explains how to go on after conflicts', async () => {
    repo.git('checkout', '-qb', 'topic');
    const topic = repo.commit('a.txt', 'topic\n', 'topic');
    repo.git('checkout', '-q', 'main');
    repo.commit('a.txt', 'main\n', 'main');
    host.answer({});
    await operations.handle({ type: 'cherryPick', payload: { hashes: [topic] } });
    expect(shown.at(-1)).toContain('cherry-pick stopped with 1 conflicted file.');
    expect(host.opened).toEqual([UNCOMMITTED]);
    expect(host.refreshes).toBe(1);
  });
});

describe('branch and tag names', () => {
  it.each(['main', 'feature/login', 'v1.2.3', 'ünïcode', 'a-b_c'])('accepts %s', (name) => {
    expect(refNameError(name)).toBeUndefined();
  });
  it.each(['', '-f', 'a b', 'a..b', 'a~1', '/a', 'a/', 'a.lock', '.a', 'a/.b', '@', 'a@{1}', 'a\\b'])('rejects "%s"', (name) => {
    expect(refNameError(name)).toBeDefined();
  });
});
