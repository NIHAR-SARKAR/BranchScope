import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Operations } from '../operations';
import { UNCOMMITTED } from '../shared/messages';
import { FakeHost, MemoryStorage } from './fakeHost';
import { TestRepo } from './testRepo';
import { resetPrompts, shown } from './vscodeStub';

describe('conflicts', () => {
  let repo: TestRepo;
  let base: string;

  beforeEach(() => {
    repo = new TestRepo();
    base = repo.commit('a.txt', 'base\n', 'base');
  });
  afterEach(() => repo.dispose());

  /** Leaves `main` and `feat` with different versions of a.txt, on `main`. */
  const diverge = () => {
    repo.git('checkout', '-qb', 'feat');
    const feat = repo.commit('a.txt', 'feat\n', 'feat work');
    repo.git('checkout', '-q', 'main');
    repo.commit('a.txt', 'main\n', 'main work');
    return feat;
  };

  it('continues a merge after its conflicts are resolved', async () => {
    diverge();
    await expect(repo.client.merge('refs/heads/feat')).rejects.toThrow('CONFLICT');
    expect(await repo.client.getStatus()).toMatchObject({ operation: 'merge', conflicts: 1 });
    repo.write('a.txt', 'both\n');
    repo.git('add', '.');
    await repo.client.finishOperation('merge', 'continue');
    expect(await repo.client.getStatus()).toMatchObject({ operation: undefined, changes: 0 });
  });

  it('continues a rebase and aborts a cherry-pick', async () => {
    const feat = diverge();
    await expect(repo.client.rebase('refs/heads/feat')).rejects.toThrow();
    expect(await repo.client.getOperation()).toBe('rebase');
    repo.write('a.txt', 'both\n');
    repo.git('add', '.');
    await repo.client.finishOperation('rebase', 'continue');
    expect(await repo.client.getOperation()).toBeUndefined();
    expect(repo.git('log', '--format=%s')).toBe('main work\nfeat work\nbase');

    repo.git('reset', '-q', '--hard', base);
    repo.commit('a.txt', 'again\n', 'again');
    await expect(repo.client.cherryPick([feat])).rejects.toThrow();
    expect(await repo.client.getOperation()).toBe('cherry-pick');
    await repo.client.finishOperation('cherry-pick', 'abort');
    expect(await repo.client.getOperation()).toBeUndefined();
  });

  it('names both sides, and resolves with either of them', async () => {
    const { client } = repo;
    diverge();
    await expect(client.merge('feat')).rejects.toThrow('CONFLICT');
    const merging = await client.getWorkingTree();
    expect(merging).toMatchObject({ staged: [], unstaged: [], ours: 'main', theirs: 'feat', preparedMessage: "Merge branch 'feat'" });
    expect(await client.hasConflictMarkers('a.txt')).toBe(true);
    await client.resolveConflict(merging.conflicts[0], 'theirs');
    expect(repo.read('a.txt')).toBe('feat\n');
    await client.commit({ message: 'Merged' });
    expect(repo.git('log', '-1', '--format=%s %P').split(' ')).toHaveLength(3);
    repo.git('reset', '-q', '--hard', 'HEAD~1');

    // In a rebase git calls the branch being rebased "theirs".
    await expect(client.rebase('refs/heads/feat')).rejects.toThrow();
    const rebasing = await client.getWorkingTree();
    expect(rebasing).toMatchObject({ ours: 'feat', theirs: 'main', preparedMessage: '' });
    await client.resolveConflict(rebasing.conflicts[0], 'theirs');
    await client.finishOperation('rebase', 'continue');
    expect(repo.read('a.txt')).toBe('main\n');
  });

  it('resolves a file that one side has deleted', async () => {
    const { client } = repo;
    repo.git('checkout', '-qb', 'feat');
    repo.git('rm', '-q', 'a.txt');
    repo.git('commit', '-qm', 'delete');
    repo.git('checkout', '-q', 'main');
    repo.commit('a.txt', 'main\n', 'main work');
    for (const using of ['ours', 'theirs'] as const) {
      await expect(client.merge('refs/heads/feat')).rejects.toThrow('CONFLICT');
      const { conflicts } = await client.getWorkingTree();
      expect(conflicts).toEqual([{ path: 'a.txt', oursDeleted: false, theirsDeleted: true }]);
      await client.resolveConflict(conflicts[0], using);
      expect((await client.getWorkingTree()).conflicts).toEqual([]);
      expect(repo.git('ls-files')).toBe(using === 'ours' ? 'a.txt' : '');
      repo.git('merge', '--abort');
    }
  });

  it('reports conflicts of a stash, where git has no operation to continue', async () => {
    const { client } = repo;
    repo.write('a.txt', 'stashed\n');
    await client.stashChanges({});
    repo.commit('a.txt', 'main\n', 'main work');
    const host = new FakeHost();
    resetPrompts('Mark as Resolved Anyway');
    const operations = new Operations(client, host, new MemoryStorage());
    await operations.tagsAndStashes.applyStash('pop', (await client.getStashes())[0]);
    expect(shown).toEqual(['BranchScope: The changes were applied with 1 conflicted file. Resolve them in the graph.']);
    expect(host.opened).toEqual([UNCOMMITTED]);
    await operations.workingTree.resolve((await client.getWorkingTree()).conflicts, 'file');
    expect(shown.at(-1)).toContain('still contains conflict markers');
    expect((await client.getWorkingTree()).conflicts).toEqual([]);
  });
});
