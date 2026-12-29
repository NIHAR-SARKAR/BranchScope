import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { TestRepo } from './testRepo';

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
    await expect(repo.client.cherryPick(feat)).rejects.toThrow();
    expect(await repo.client.getOperation()).toBe('cherry-pick');
    await repo.client.finishOperation('cherry-pick', 'abort');
    expect(await repo.client.getOperation()).toBeUndefined();
  });
});
