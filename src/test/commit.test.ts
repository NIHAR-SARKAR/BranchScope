import * as fs from 'fs';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Operations } from '../operations';
import { FakeHost, MemoryStorage } from './fakeHost';
import { TestRepo } from './testRepo';
import { resetPrompts, shown } from './vscodeStub';

describe('committing', () => {
  let repo: TestRepo;
  let host: FakeHost;
  let operations: Operations;

  beforeEach(() => {
    repo = new TestRepo();
    host = new FakeHost();
    operations = new Operations(repo.client, host, new MemoryStorage());
    resetPrompts();
  });
  afterEach(() => repo.dispose());

  const names = async () => {
    const { staged, unstaged } = await repo.client.getWorkingTree();
    return { staged: staged.map((f) => `${f.status} ${f.path}`), unstaged: unstaged.map((f) => `${f.status} ${f.path}`) };
  };
  const log = (format: string) => repo.git('log', '-1', `--format=${format}`);

  it('stages and unstages before the first commit, and makes it', async () => {
    const { client } = repo;
    repo.write('a[1] ü.txt', 'x\n');
    const [file] = (await client.getWorkingTree()).unstaged;
    await client.stage([file]);
    expect(await names()).toEqual({ staged: ['A a[1] ü.txt'], unstaged: [] });
    await client.unstage([{ ...file, status: 'A' }]);
    expect(await names()).toEqual({ staged: [], unstaged: ['U a[1] ü.txt'] });
    await client.stage([file]);
    await client.commit({ message: '#1 is not a comment\n\nBody', newBranch: 'start' });
    expect(log('%B')).toBe('#1 is not a comment\n\nBody');
    expect(await client.getCurrentBranch()).toBe('start');
  });

  it('waits for every click before the changes are read again', async () => {
    for (const name of ['a.txt', 'b.txt', 'c.txt']) repo.write(name, name);
    const { unstaged } = await repo.client.getWorkingTree();
    void operations.handle({ type: 'stage', payload: { files: [unstaged[0]] } });
    const settled = operations.whenFilesSettle();
    void operations.handle({ type: 'stage', payload: { files: [unstaged[1]] } });
    await settled;
    expect(await names()).toEqual({ staged: ['A a.txt', 'A b.txt'], unstaged: ['U c.txt'] });
  });

  it('shows a partly staged file on both sides, and treats a rename as one', async () => {
    const { client } = repo;
    repo.commit('a.txt', 'one\ntwo\nthree\nfour\n', 'base');
    repo.write('a.txt', '1\ntwo\nthree\nfour\n');
    repo.git('add', '.');
    repo.write('a.txt', '1\ntwo\nthree\n4\n');
    expect(await names()).toEqual({ staged: ['M a.txt'], unstaged: ['M a.txt'] });
    // Discarding goes back to what is staged, not to the last commit.
    await client.discard((await client.getWorkingTree()).unstaged);
    expect(repo.read('a.txt')).toBe('1\ntwo\nthree\nfour\n');
    repo.git('reset', '-q', '--hard');
    repo.git('mv', 'a.txt', 'b.txt');
    const { staged } = await client.getWorkingTree();
    expect(staged).toMatchObject([{ status: 'R', path: 'b.txt', oldPath: 'a.txt' }]);
    await client.unstage(staged);
    expect(await names()).toEqual({ staged: [], unstaged: ['D a.txt', 'U b.txt'] });
  });

  it('stages more files than fit on one command line', async () => {
    const count = 400;
    for (let i = 0; i < count; i++) repo.write(`${'long-name-'.repeat(9)}${i}.txt`, '');
    await repo.client.stage((await repo.client.getWorkingTree()).unstaged);
    expect((await repo.client.getWorkingTree()).staged).toHaveLength(count);
  });

  it('amends with author, date and sign-off', async () => {
    repo.commit('a.txt', 'base\n', 'bad mesage');
    await repo.client.commit({ message: 'Good message', amend: true, signOff: true, author: 'Ada <ada@example.com>', date: '2026-01-02T03:04:05' });
    expect(log('%s|%an|%ae|%ad|%cn')).toMatch(/^Good message\|Ada\|ada@example.com\|Fri Jan 2 03:04:05 2026/);
    expect(log('%b')).toBe('Signed-off-by: Test User <test@example.com>');
    expect(repo.git('rev-list', '--count', 'HEAD')).toBe('1');
  });

  it('returns to the previous branch when a hook refuses the commit', async () => {
    repo.commit('a.txt', 'base\n', 'base');
    fs.writeFileSync(path.join(repo.dir, '.git', 'hooks', 'pre-commit'), '#!/bin/sh\necho "tests failed" >&2\nexit 1\n', { mode: 0o755 });
    repo.write('a.txt', 'change\n');
    const { unstaged } = await repo.client.getWorkingTree();
    await operations.workingTree.commit({ message: 'x', newBranch: 'topic' }, unstaged, false);
    expect(shown).toEqual(['BranchScope: tests failed']);
    expect(host.committed).toEqual([]);
    expect(repo.git('branch', '--format=%(refname:short)')).toBe('main');
    expect(await names()).toEqual({ staged: ['M a.txt'], unstaged: [] });
  });

  it('commits only the files it was given, and warns before amending a pushed commit', async () => {
    const remote = new TestRepo(true);
    try {
      repo.commit('a.txt', 'base\n', 'base');
      repo.git('remote', 'add', 'origin', remote.dir);
      repo.git('push', '-q', '-u', 'origin', 'main');
      repo.write('a.txt', 'change\n');
      const { unstaged, headPushedTo } = await repo.client.getWorkingTree();
      expect(headPushedTo).toBe('origin/main');
      repo.write('appeared-later.txt', '');
      await operations.workingTree.commit({ message: 'Change' }, unstaged, true);
      expect(host.committed).toEqual(['Change']);
      expect(remote.git('log', '-1', '--format=%s', 'main')).toBe('Change');
      expect(await names()).toEqual({ staged: [], unstaged: ['U appeared-later.txt'] });
      await operations.workingTree.commit({ message: 'Amended', amend: true }, [], false);
      expect(shown.at(-1)).toContain('already pushed');
      expect(log('%s')).toBe('Change');
    } finally {
      remote.dispose();
    }
  });
});
