import * as fs from 'fs';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { formatAge, formatNote, rankByAge } from '../blameFormat';
import { unquote } from '../git/blame';
import { UNCOMMITTED } from '../shared/messages';
import { TestRepo } from './testRepo';

describe('looking into the past', () => {
  let repo: TestRepo;
  const hash: Record<string, string> = {};

  beforeAll(() => {
    repo = new TestRepo();
    hash.first = repo.commit('ä file.txt', 'one\ntwo\nthree\n', 'first');
    fs.mkdirSync(`${repo.dir}/dir`);
    hash.second = repo.commit('ä file.txt', 'one\nTWO\nthree\n', 'second');
    fs.writeFileSync(`${repo.dir}/dir/image.png`, Buffer.from([0, 255, 254, 10, 13]));
    hash.image = repo.commit('b.txt', 'b\n', 'image');
    repo.git('reset', '-q', '--hard', hash.second);
  });
  afterAll(() => repo.dispose());

  it('says who changed each line, and what was there before', async () => {
    const lines = await repo.client.blame('ä file.txt');
    expect(lines.map((l) => l.commit.summary)).toEqual(['first', 'second', 'first']);
    expect(lines[1].commit).toMatchObject({ hash: hash.second, author: 'Test User', email: 'test@example.com', previous: { hash: hash.first, path: 'ä file.txt' }, isUncommitted: false });
    expect(lines[0].commit.previous).toBeUndefined();
    expect((await repo.client.blame('ä file.txt', { ref: hash.first })).every((l) => l.commit.hash === hash.first)).toBe(true);
  });

  it('knows lines that are not saved yet', async () => {
    const lines = await repo.client.blame('ä file.txt', { content: 'zero\none\nTWO\nthree\n' });
    expect(lines.map((l) => [l.commit.isUncommitted, l.originalLine])).toEqual([[true, 1], [false, 1], [false, 2], [false, 3]]);
  });

  it('reads names git has put in quotes', () => {
    expect(unquote('"\\303\\244 \\"x\\"\\t.txt"')).toBe('ä "x"\t.txt');
    expect(unquote('plain name.txt')).toBe('plain name.txt');
  });

  it('lists the files of a commit, and reads those that are not text', async () => {
    expect(await repo.client.getFiles(hash.image)).toEqual({ paths: ['b.txt', 'dir/image.png', 'ä file.txt'], submodules: [] });
    expect([...(await repo.client.getFileBytes(hash.image, 'dir/image.png'))]).toEqual([0, 255, 254, 10, 13]);
    repo.git('update-index', '--add', '--cacheinfo', `160000,${hash.first},module`);
    repo.git('commit', '-qm', 'module');
    expect((await repo.client.getFiles('HEAD')).submodules).toEqual(['module']);
    repo.git('reset', '-q', '--hard', hash.second);
  });

  it('lists earlier positions and knows which commits are lost', async () => {
    const entries = await repo.client.getReflog('HEAD');
    expect(entries[0]).toMatchObject({ name: 'HEAD@{0}', hash: hash.second, action: expect.stringContaining('reset: moving to'), message: 'second', isLost: false });
    expect(Number.isNaN(Date.parse(entries[0].date))).toBe(false);
    expect(entries.find((e) => e.hash === hash.image)).toMatchObject({ isLost: true, parents: [hash.second] });
    expect((await repo.client.getReflog('refs/heads/main')).map((e) => e.name)).toContain('main@{1}');
    expect(await repo.client.getReflog('refs/heads/nowhere')).toEqual([]);
  });

  it('finds commits by any name', async () => {
    expect(await repo.client.resolveCommit(hash.image.slice(0, 8))).toBe(hash.image);
    expect(await repo.client.resolveCommit('HEAD~1')).toBe(hash.first);
    expect(await repo.client.resolveCommit('nothing')).toBeUndefined();
    expect(await repo.client.resolveCommit('--all')).toBeUndefined();
  });

  it('writes all changes as text', async () => {
    const text = async (from: string | undefined, to: string) => (await repo.client.getPatchText(from, to)).toString();
    expect(await text(undefined, hash.second)).toMatch(/^commit [^]*second[^]*-two\n\+TWO/);
    expect(await text(undefined, hash.first)).toContain('+three');
    expect(await text(hash.first, hash.second)).toMatch(/^diff --git/);
    repo.write('ä file.txt', 'changed\n');
    expect(await text(undefined, UNCOMMITTED)).toContain('+changed');
    repo.git('checkout', '-q', '.');
  });
});

describe('blame notes', () => {
  const commit = (time: number, author = 'Ann') => ({ hash: String(time), author, email: '', time, summary: '', isUncommitted: false });
  it('are equally wide', () => {
    const notes = [commit(0), commit(1e9, 'A very long name indeed'), { ...commit(0), isUncommitted: true }].map((c) => formatNote(c, 1e9));
    expect(new Set(notes.map((n) => n.length)).size).toBe(1);
  });
  it('tell the age', () => {
    expect([30, 90, 7200, 86400, 86400 * 15, 86400 * 70, 86400 * 800].map((age) => formatAge(1e9 - age, 1e9))).toEqual(['now', '1 min', '2 hrs', '1 day', '2 wks', '2 mo', '2 yrs']);
  });
  it('rank commits from old to new', () => {
    const [old, middle, recent] = [commit(1), commit(900), commit(1000)];
    const ranks = rankByAge([recent, old, middle, old].map((c) => ({ commit: c, originalLine: 1 })));
    expect([old, middle, recent].map((c) => ranks.get(c))).toEqual([0, 0.5, 1]);
  });
});
