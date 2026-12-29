import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestRepo } from './testRepo';

describe('changing a repository', () => {
  let repo: TestRepo;
  let base: string;

  beforeEach(() => {
    repo = new TestRepo();
    base = repo.commit('a.txt', 'base\n', 'base');
  });
  afterEach(() => repo.dispose());

  it('creates, renames, checks out and deletes branches', async () => {
    const { client } = repo;
    await client.createBranch('topic', base);
    expect(await client.getCurrentBranch()).toBe('topic');
    await client.renameBranch('topic', 'renamed');
    repo.commit('b.txt', 'b', 'unmerged');
    await client.checkoutBranch('main');
    await expect(client.deleteBranch('renamed')).rejects.toMatchObject({ stderr: expect.stringContaining('not fully merged') });
    await client.deleteBranch('renamed', true);
    expect((await client.getRefs()).branches.map((b) => b.name)).toEqual(['main']);
    await client.checkoutDetached(base);
    expect(await client.getCurrentBranch()).toBeUndefined();
  });

  it('refuses names git would read as options', async () => {
    await expect(repo.client.deleteTag('--list')).rejects.toThrow('Invalid name');
  });

  it('resets', async () => {
    repo.commit('a.txt', 'second\n', 'second');
    await repo.client.reset(base, 'soft');
    expect(repo.read('a.txt')).toBe('second\n');
    await repo.client.reset(base, 'hard');
    expect(repo.read('a.txt')).toBe('base\n');
  });

  it('creates and deletes tags', async () => {
    await repo.client.addTag('light', 'HEAD');
    await repo.client.addTag('noted', 'HEAD', 'message');
    expect(repo.git('cat-file', '-t', 'noted')).toBe('tag');
    await repo.client.deleteTag('light');
    expect((await repo.client.getRefs()).tags.map((t) => t.name)).toEqual(['noted']);
  });

  it('cherry-picks and reverts merge commits', async () => {
    repo.git('checkout', '-qb', 'feat');
    repo.commit('f.txt', 'f', 'feat work');
    repo.git('checkout', '-q', 'main');
    repo.git('merge', '-q', '--no-ff', '-m', 'merge', 'feat');
    const merge = repo.git('rev-parse', 'HEAD');
    await repo.client.revert([merge], { mainline: 1 });
    expect(repo.git('ls-files')).toBe('a.txt');
    repo.git('reset', '-q', '--hard', base);
    await repo.client.cherryPick([merge], { mainline: 1 });
    expect(repo.git('ls-files')).toBe('a.txt\nf.txt');
  });

  it('never touches a different stash than the one shown', async () => {
    for (const name of ['first', 'second']) {
      repo.write('a.txt', name);
      repo.git('stash', 'push', '-qm', name);
    }
    const [second, first] = await repo.client.getStashes();
    await repo.client.stash('drop', second);
    // "first" has moved from position 1 to 0 in the meantime.
    await expect(repo.client.stash('drop', first)).rejects.toThrow('stash list has changed');
    await repo.client.stash('pop', { ...first, index: 0 });
    expect(repo.read('a.txt')).toBe('first');
  });
});
