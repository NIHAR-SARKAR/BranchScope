import { defaultLogOptions } from '../git/gitReader';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { ALL, TestRepo } from './testRepo';

describe('reading history', () => {
  let repo: TestRepo;
  let remote: TestRepo;
  const hash: Record<string, string> = {};

  beforeAll(() => {
    repo = new TestRepo();
    remote = new TestRepo(true);
    hash.root = repo.commit('a.txt', '1\n2\n3\n', 'root');
    hash.pipe = repo.commit('a.txt', '1\n2\n3\n4\n', 'fix: a | b COMMIT: c');
    hash.body = repo.commit('a.txt', '1\n2\n3\n4\n5\n', 'subject', 'line one\nline two\n\nX\tnot a file');
    repo.git('mv', 'a.txt', 'ü file.txt');
    repo.git('commit', '-qm', 'rename');
    hash.rename = repo.git('rev-parse', 'HEAD');
    repo.git('checkout', '-qb', 'feat');
    hash.feat = repo.commit('f.txt', 'one\ntwo\n', 'feat work');
    repo.git('checkout', '-q', 'main');
    hash.main = repo.commit('m.txt', 'm\n', 'main work');
    repo.git('merge', '-q', '--no-ff', 'feat', '-m', 'merge feat');
    hash.merge = repo.git('rev-parse', 'HEAD');
    repo.git('tag', 'light');
    repo.git('tag', '-a', 'annotated', '-m', 'message');
    repo.git('remote', 'add', 'origin', remote.dir);
    repo.git('push', '-q', '-u', 'origin', 'main');
    repo.git('remote', 'set-head', 'origin', 'main');
    repo.git('checkout', '-qb', 'other', hash.rename);
    hash.other = repo.commit('o.txt', 'o', 'other work');
    repo.git('push', '-q', 'origin', 'other');
    repo.git('checkout', '-q', 'main');
    repo.git('branch', '-qD', 'other');
    repo.write('m.txt', 'stashed\n');
    repo.git('stash', 'push', '-qm', 'my | stash');
  });

  afterAll(() => {
    repo.dispose();
    remote.dispose();
  });

  it('keeps separators in commit messages apart from the author and date', async () => {
    const { commits } = await repo.client.getLog(ALL, 0, 100);
    const commit = commits.find((c) => c.hash === hash.pipe)!;
    expect(commit.message).toBe('fix: a | b COMMIT: c');
    expect(commit.author).toBe('Test User');
    expect(commit.email).toBe('test@example.com');
    expect(Number.isNaN(Date.parse(commit.date))).toBe(false);
  });

  it('lists children before parents and leaves stashes out', async () => {
    const { commits, hasMore } = await repo.client.getLog(ALL, 0, 100);
    expect(commits).toHaveLength(8);
    expect(hasMore).toBe(false);
    const row = new Map(commits.map((c, i) => [c.hash, i]));
    for (const c of commits) for (const p of c.parents) expect(row.get(p)!).toBeGreaterThan(row.get(c.hash)!);
  });

  it('pages without gaps and knows when history ends', async () => {
    const all = (await repo.client.getLog(ALL, 0, 100)).commits.map((c) => c.hash);
    const [first, second] = await Promise.all([repo.client.getLog(ALL, 0, 4), repo.client.getLog(ALL, 4, 4)]);
    expect([...first.commits, ...second.commits].map((c) => c.hash)).toEqual(all);
    expect(first.hasMore).toBe(true);
    // Exactly the last page: there is nothing after it.
    expect(second.hasMore).toBe(false);
  });

  it('labels commits with branches and both kinds of tags, but not origin/HEAD', async () => {
    const { commits } = await repo.client.getLog(ALL, 0, 100);
    const refs = commits.find((c) => c.hash === hash.merge)!.refs.map((r) => r.fullName);
    expect(refs.sort()).toEqual(['refs/heads/main', 'refs/remotes/origin/main', 'refs/tags/annotated', 'refs/tags/light']);
  });

  it('hides branches and remotes', async () => {
    expect(await repo.messages()).toContain('other work');
    expect(await repo.messages({ hiddenRefs: [], showRemotes: false })).not.toContain('other work');
    expect(await repo.messages({ hiddenRefs: ['refs/remotes/origin/other'], showRemotes: true })).not.toContain('other work');
    const onlyFeat = await repo.messages({ hiddenRefs: ['refs/heads/main'], showRemotes: false });
    expect(onlyFeat[0]).toBe('feat work');
    expect(await repo.messages({ hiddenRefs: ['refs/heads/main', 'refs/heads/feat'], showRemotes: false })).toEqual([]);
  });

  it('follows a file across renames', async () => {
    expect(await repo.messages({ ...ALL, filePath: 'ü file.txt' })).toEqual(['rename', 'subject', 'fix: a | b COMMIT: c', 'root']);
  });

  it('finds commits by file name, ignoring case', async () => {
    expect(await repo.client.findCommitsByFile('F.TX', ALL)).toContain(hash.feat);
    expect(await repo.client.findCommitsByFile('o.txt', { hiddenRefs: [], showRemotes: false })).not.toContain(hash.other);
    expect(await repo.client.findCommitsByFile('nothing[*', ALL)).toEqual([]);
  });

  it('reads multi-line messages, statistics and files', async () => {
    const detail = await repo.client.getCommitDetail(hash.body);
    expect(detail.body).toBe('line one\nline two\n\nX\tnot a file');
    expect(detail.changedFiles).toEqual([{ path: 'a.txt', oldPath: undefined, status: 'M', insertions: 1, deletions: 0 }]);
    expect(detail.stats).toEqual({ files: 1, insertions: 1, deletions: 0 });
  });

  it('reads renames with unusual file names', async () => {
    const { changedFiles } = await repo.client.getCommitDetail(hash.rename);
    expect(changedFiles).toEqual([{ path: 'ü file.txt', oldPath: 'a.txt', status: 'R', insertions: 0, deletions: 0 }]);
  });

  it('shows what a merge brought in, and the files of the first commit', async () => {
    const merge = await repo.client.getCommitDetail(hash.merge);
    expect(merge.parents).toEqual([hash.main, hash.feat]);
    expect(merge.changedFiles.map((f) => [f.path, f.status, f.insertions])).toEqual([['f.txt', 'A', 2]]);
    const root = await repo.client.getCommitDetail(hash.root);
    expect(root.changedFiles.map((f) => [f.path, f.status, f.insertions])).toEqual([['a.txt', 'A', 3]]);
  });

  it('reports the repository state', async () => {
    repo.write('new.txt', 'x');
    const state = await repo.client.getRepoState();
    expect(state.remotes).toEqual(['origin']);
    expect(state.status).toMatchObject({ head: hash.merge, branch: 'main', changes: 1, conflicts: 0, operation: undefined });
    expect(state.stashes.map((s) => [s.index, s.message])).toEqual([[0, 'On main: my | stash']]);
    expect(state.branches.find((b) => b.current)).toMatchObject({ name: 'main', upstream: 'origin/main', ahead: 0 });
    expect(state.branches.map((b) => b.fullName)).not.toContain('refs/remotes/origin/HEAD');
  });
});

describe('unusual repositories', () => {
  it('handles a repository without commits', async () => {
    const repo = new TestRepo();
    expect(await repo.client.getLog(ALL, 0, 10)).toEqual({ commits: [], hasMore: false, next: 0 });
    expect((await repo.client.getRepoState()).status).toMatchObject({ head: undefined, branch: 'main' });
    repo.dispose();
  });

  it('does not corrupt long non-English output', async () => {
    const repo = new TestRepo();
    const text = '日本語テキスト\n'.repeat(40000);
    repo.commit('a.txt', text, 'big');
    expect((await repo.client.getFileContent('HEAD', 'a.txt')) === text).toBe(true);
    repo.dispose();
  });
});

describe('recent commits', () => {
  it('compares the branch with its upstream', async () => {
    const repo = new TestRepo();
    try {
      expect(await repo.client.getRecent(10)).toMatchObject({ commits: [], ahead: 0, behind: 0 });
      const base = repo.commit('a', '1', 'base');
      expect(await repo.client.getRecent(10)).toMatchObject({ commits: [{ message: 'base' }], ahead: 0, incoming: [] });

      repo.git('checkout', '-q', '-b', 'other');
      repo.commit('b', '1', 'theirs 1');
      repo.commit('b', '2', 'theirs 2');
      repo.git('checkout', '-q', 'main');
      repo.git('branch', '-q', '--set-upstream-to=other');
      const ours = repo.commit('c', '1', 'ours');
      const recent = await repo.client.getRecent(10);
      expect(recent).toMatchObject({ upstream: 'other', ahead: 1, behind: 2 });
      expect(recent.commits.map((c) => c.hash)).toEqual([ours, base]);
      expect(recent.incoming.map((c) => c.message)).toEqual(['theirs 2', 'theirs 1']);
      expect([...recent.unpushed]).toEqual([ours]);

      repo.git('branch', '-q', '-D', 'other');
      expect(await repo.client.getRecent(1)).toMatchObject({ commits: [{ message: 'ours' }], incoming: [] });
    } finally {
      repo.dispose();
    }
  });
});

describe('tags turned off', () => {
  it('leaves out their labels and the commits that only they keep', async () => {
    const repo = new TestRepo();
    try {
      repo.commit('a', '1', 'base');
      repo.git('tag', 'on-main');
      repo.git('checkout', '-q', '--detach');
      repo.commit('a', '2', 'only tagged');
      repo.git('tag', 'aside');
      repo.git('checkout', '-q', 'main');
      const read = async (showTags: boolean) =>
        (await repo.client.getLog(ALL, 0, 10, { ...defaultLogOptions, showTags })).commits.map((c) => [c.message, ...c.refs.map((r) => r.name)]);
      expect(await read(true)).toEqual([['only tagged', 'aside'], ['base', 'main', 'on-main']]);
      expect(await read(false)).toEqual([['base', 'main']]);
    } finally {
      repo.dispose();
    }
  });
});
