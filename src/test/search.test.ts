import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { LogFilter } from '../shared/messages';
import { ALL, TestRepo } from './testRepo';

describe('searching and filtering the whole history', () => {
  let repo: TestRepo;
  const env = (date: string, name = 'Test User') => ({ GIT_AUTHOR_DATE: date, GIT_COMMITTER_DATE: date, GIT_AUTHOR_NAME: name });
  const commitAt = (date: string, file: string, content: string, message: string[], name?: string) => {
    Object.assign(process.env, env(date, name));
    try {
      return repo.commit(file, content, ...message);
    } finally {
      for (const key of Object.keys(env(''))) delete process.env[key];
    }
  };
  const find = async (filter: LogFilter, query = {}) => (await repo.client.getLog({ ...ALL, ...query, filter }, 0, 100)).commits.map((c) => c.message);
  const search = (text: string, scope: NonNullable<LogFilter['search']>['scope'] = 'all', isRegex = false) => ({ search: { text, scope, isRegex } });

  beforeAll(() => {
    repo = new TestRepo();
    commitAt('2024-01-01T12:00:00Z', 'a.txt', 'one\n', ['first']);
    commitAt('2024-02-01T00:30:00', 'a.txt', 'one\nsum(a[0])\n', ['second', 'explains the reason'], 'Alice');
    repo.git('tag', 'v1');
    repo.git('checkout', '-qb', 'topic');
    commitAt('2024-02-10T12:00:00Z', 'Sub Dir.txt', 'two\n', ['topic work'], 'Bob.*');
    repo.git('checkout', '-q', 'main');
    commitAt('2024-02-28T23:30:00', 'a.txt', 'one\n', ['third']);
    Object.assign(process.env, env('2024-03-01T12:00:00Z'));
    repo.git('merge', '-q', '--no-ff', 'topic', '-m', 'merge topic');
    for (const key of Object.keys(env(''))) delete process.env[key];
  });
  afterAll(() => repo.dispose());

  it('looks at complete messages, authors and labels', async () => {
    expect(await find(search('REASON'))).toEqual(['second']);
    expect(await find(search('alice'))).toEqual(['second']);
    expect(await find(search('v1'))).toEqual(['second']);
    expect(await find(search('-topic -first'))).toEqual(['third', 'second']);
    expect(await find(search('^t(hird|opic)', 'message', true))).toEqual(expect.arrayContaining(['third', 'topic work']));
    // The text used for searching is not sent to the graph.
    expect((await repo.client.getLog({ ...ALL, filter: search('reason') }, 0, 9)).commits[0]).not.toHaveProperty('body');
  });

  it('finds commits by changed code, as text or as a pattern', async () => {
    expect(await find(search('SUM(a[0])', 'code'))).toEqual(['third', 'second']);
    expect(await find(search('^t[wx]o$', 'code', true))).toEqual(['topic work']);
    expect(await find({ ...search('sum(', 'code'), author: 'alice' })).toEqual(['second']);
  });

  it('finds commits by file', async () => {
    expect(await find(search('sub dir', 'file'))).toEqual(['topic work']);
  });

  it('filters by author, whole days, merges and labels', async () => {
    expect(await find({ author: 'bob.*' })).toEqual(['topic work']);
    expect(await find({ since: '2024-02-01', until: '2024-02-28' })).toEqual(expect.arrayContaining(['third', 'topic work', 'second']));
    expect(await find({ since: '2024-02-01', until: '2024-02-28' })).toHaveLength(3);
    expect(await find({ noMerges: true })).not.toContain('merge topic');
    expect((await find({ onlyLabelled: true })).sort()).toEqual(['merge topic', 'second', 'topic work']);
  });

  it('shows what one branch has and another does not', async () => {
    expect(await find({ from: 'v1', to: 'topic' })).toEqual(['topic work']);
    expect(await find({ from: 'topic' })).toEqual(['merge topic', 'third']);
    expect(await find({ to: 'refs/heads/topic' })).toEqual(['topic work', 'second', 'first']);
    await expect(find({ from: 'nowhere' })).rejects.toThrow();
    await expect(find({ to: '--output=x' })).rejects.toThrow('Invalid name');
  });

  it('shows the history of a folder, and combines it with a filter', async () => {
    repo.git('checkout', '-qb', 'folders');
    repo.git('mv', 'a.txt', 'b.txt');
    const fs = await import('fs');
    fs.mkdirSync(`${repo.dir}/dir`);
    repo.commit('dir/x.txt', 'x', 'in dir');
    repo.commit('dir/x.txt', 'y', 'again in dir');
    repo.commit('b.txt', 'y', 'outside');
    expect(await repo.messages({ ...ALL, filePath: 'dir/' })).toEqual(['again in dir', 'in dir']);
    expect(await find(search('again'), { filePath: 'dir/' })).toEqual(['again in dir']);
    // Also changes that were taken back again on their branch.
    repo.git('checkout', '-qb', 'side');
    repo.commit('dir/x.txt', 'z', 'try');
    repo.commit('dir/x.txt', 'y', 'take back');
    repo.git('checkout', '-q', 'folders');
    repo.commit('b.txt', 'z', 'meanwhile');
    repo.git('merge', '-q', '--no-ff', 'side', '-m', 'merge side');
    expect((await repo.messages({ ...ALL, filePath: 'dir/' })).sort()).toEqual(['again in dir', 'in dir', 'take back', 'try']);
  });

  it('can be cancelled', async () => {
    const reading = new AbortController();
    const result = repo.client.getLog({ ...ALL, filter: search('x') }, 0, 100, undefined, reading.signal);
    reading.abort();
    await expect(result).rejects.toThrow('Cancelled');
  });
});
