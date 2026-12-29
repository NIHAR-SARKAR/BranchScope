import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { UNCOMMITTED } from '../shared/messages';
import { ALL, TestRepo } from './testRepo';

describe('working tree, stashes and history edits', () => {
  let repo: TestRepo;
  let base: string;

  beforeEach(() => {
    repo = new TestRepo();
    base = repo.commit('a.txt', 'base\n', 'base');
  });
  afterEach(() => repo.dispose());

  it('lists staged, unstaged and untracked changes, and removes them', async () => {
    const { client } = repo;
    const second = repo.commit('b.txt', 'b\n', 'second');
    repo.write('a.txt', 'base\nmore\n');
    repo.write('b.txt', 'changed\n');
    repo.git('add', 'b.txt');
    repo.write('ü new.txt', 'x');
    const detail = await client.getCommitDetail(UNCOMMITTED);
    expect(detail.parents).toEqual([second]);
    expect(detail.changedFiles.map((f) => [f.path, f.status, f.insertions])).toEqual([
      ['a.txt', 'M', 1],
      ['b.txt', 'M', 1],
      ['ü new.txt', 'U', 0],
    ]);
    const since = await client.getChangedFiles(base, UNCOMMITTED);
    expect(since.files.map((f) => f.status)).toEqual(['M', 'A', 'U']);
    await client.cleanUntracked();
    await client.reset('HEAD', 'hard');
    expect((await client.getStatus()).changes).toBe(0);
  });

  it('stashes untracked files and turns a stash into a branch', async () => {
    const { client } = repo;
    repo.write('a.txt', 'stashed\n');
    repo.write('new.txt', 'x\n');
    await client.stashChanges('my work', true);
    const [stash] = await client.getStashes();
    expect(stash).toMatchObject({ name: 'stash@{0}', base, message: 'On main: my work' });
    const detail = await client.getCommitDetail(stash.hash, true);
    expect(detail.changedFiles.map((f) => f.path)).toEqual(['a.txt', 'new.txt']);
    const added = detail.changedFiles[1];
    expect(await client.getFileContent(added.revision!, added.path)).toBe('x\n');
    await client.stashBranch('from-stash', stash);
    expect(await client.getCurrentBranch()).toBe('from-stash');
    expect(repo.read('a.txt')).toBe('stashed\n');
    expect(await client.getStashes()).toEqual([]);
  });

  it('drops a commit in the middle, but not a merge or a foreign commit', async () => {
    const { client } = repo;
    const unwanted = repo.commit('b.txt', 'b', 'unwanted');
    repo.commit('c.txt', 'c', 'wanted');
    await client.dropCommit(unwanted);
    expect(repo.git('log', '--format=%s')).toBe('wanted\nbase');
    expect(repo.git('ls-files')).toBe('a.txt\nc.txt');
    await expect(client.dropCommit(unwanted)).rejects.toThrow('checked-out branch');
    await expect(client.dropCommit(base)).rejects.toThrow('cannot be dropped');
  });

  it('finds what contains a commit, and reads tags', async () => {
    const { client } = repo;
    repo.git('tag', '-a', 'v1', '-m', 'First\n\nNotes');
    repo.git('tag', 'light');
    repo.git('checkout', '-qb', 'topic');
    const tip = repo.commit('b.txt', 'b', 'topic work');
    repo.git('checkout', '-q', 'main');
    expect(await client.getContaining(tip)).toEqual({ refs: ['topic'], inHead: false });
    const all = await client.getContaining(base);
    expect(all.inHead).toBe(true);
    expect(all.refs.sort()).toEqual(['light', 'main', 'topic', 'v1']);
    expect(await client.getTag('v1')).toMatchObject({ tagger: 'Test User', email: 'test@example.com', message: 'First\n\nNotes' });
    expect(await client.getTag('light')).toBeUndefined();
  });

  it('follows the log options', async () => {
    const { client } = repo;
    repo.git('checkout', '-qb', 'topic');
    repo.commit('b.txt', 'b', 'topic work');
    repo.git('checkout', '-q', 'main');
    repo.git('merge', '-q', '--no-ff', '-m', 'merge', 'topic');
    repo.git('branch', '-qD', 'topic');
    repo.write('.mailmap', 'Proper Name <test@example.com>\n');
    const options = { order: 'date' as const, firstParent: true, useMailmap: true, showTags: true, includeReflogs: false };
    const { commits } = await client.getLog(ALL, 0, 10, options);
    expect(commits.map((c) => c.message)).toEqual(['merge', 'base']);
    expect(commits[0].author).toBe('Proper Name');
    repo.git('reset', '-q', '--hard', base);
    const lost = await client.getLog(ALL, 0, 10, { ...options, firstParent: false, includeReflogs: true });
    expect(lost.commits.map((c) => c.message)).toContain('merge');
  });
});
