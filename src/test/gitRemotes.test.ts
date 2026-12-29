import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import type { GitRef } from '../shared/messages';
import { TestRepo } from './testRepo';

describe('remotes', () => {
  let repo: TestRepo;

  beforeEach(() => {
    repo = new TestRepo();
    repo.commit('a.txt', 'base\n', 'base');
  });
  afterEach(() => repo.dispose());

  it('publishes, pushes, fetches and pulls', async () => {
    const remote = new TestRepo(true);
    const other = new TestRepo();
    repo.git('remote', 'add', 'origin', remote.dir);
    await repo.client.push({ remote: 'origin', branch: 'main', setUpstream: true });
    repo.commit('b.txt', 'b', 'second');
    await repo.client.push({ remote: 'origin', branch: 'main' });

    other.git('remote', 'add', 'origin', remote.dir);
    await other.client.fetch();
    const ref: GitRef = { fullName: 'refs/remotes/origin/main', name: 'main', remote: 'origin', type: 'remote' };
    await other.client.checkoutRemoteBranch(ref);
    other.commit('c.txt', 'c', 'third');
    await other.client.push({ remote: 'origin', branch: 'main' });

    await repo.client.fetch();
    expect((await repo.client.getRefs()).branches.find((b) => b.current)?.behind).toBe(1);
    await repo.client.pull();
    expect(repo.git('log', '-1', '--format=%s')).toBe('third');
    remote.dispose();
    other.dispose();
  });

  it('needs force to push rewritten history, and updates other local branches', async () => {
    const remote = new TestRepo(true);
    const { client } = repo;
    await client.addRemote('origin', remote.dir);
    repo.git('branch', 'topic');
    await client.push({ remote: 'origin', branch: 'topic' });
    await client.fetch({ prune: true });
    repo.commit('a.txt', 'changed\n', 'local work');
    repo.git('branch', '-f', 'topic', 'main');
    await client.push({ remote: 'origin', branch: 'topic' });

    // Rewriting published history needs force.
    repo.git('commit', '-q', '--amend', '-m', 'amended');
    repo.git('branch', '-f', 'topic', 'main');
    await expect(client.push({ remote: 'origin', branch: 'topic' })).rejects.toThrow('rejected');
    await client.push({ remote: 'origin', branch: 'topic', force: true });
    expect(remote.git('log', '-1', '--format=%s', 'topic')).toBe('amended');

    repo.git('branch', '-f', 'topic', 'main~1');
    const topic: GitRef = { fullName: 'refs/remotes/origin/topic', name: 'topic', remote: 'origin', type: 'remote' };
    await client.fetchIntoLocal(topic, false);
    expect(repo.git('log', '-1', '--format=%s', 'topic')).toBe('amended');
    remote.dispose();
  });

  it('manages tags and branches on a remote, and the remotes themselves', async () => {
    const remote = new TestRepo(true);
    const { client } = repo;
    await client.addRemote('origin', remote.dir);
    await client.push({ remote: 'origin', branch: 'main', remoteBranch: 'topic' });
    await client.addTag('v1', 'HEAD');
    await client.pushTag('origin', 'v1');
    expect(remote.git('tag')).toBe('v1');
    await client.fetch({ pruneTags: true });
    await client.deleteOnRemote('origin', 'refs/tags/v1');
    await client.deleteOnRemote('origin', 'refs/heads/topic');
    expect(remote.git('for-each-ref')).toBe('');

    await client.setRemoteUrl('origin', 'https://token@github.com/o/r.git');
    await client.renameRemote('origin', 'upstream');
    expect((await client.getRepoState()).webUrl).toBe('https://github.com/o/r');
    await client.removeRemote('upstream');
    expect(await client.getRemotes()).toEqual([]);
    remote.dispose();
  });
});
