import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Operations } from '../operations';
import { UNCOMMITTED } from '../shared/messages';
import { FakeHost, MemoryStorage } from './fakeHost';
import { TestRepo } from './testRepo';
import { resetPrompts, shown } from './vscodeStub';

describe('cherry-pick and revert', () => {
  let repo: TestRepo;
  let host: FakeHost;
  let operations: Operations;
  beforeEach(() => {
    repo = new TestRepo();
    repo.commit('a.txt', '0\n', 'base');
    host = new FakeHost();
    operations = new Operations(repo.client, host, new MemoryStorage());
    resetPrompts();
  });
  afterEach(() => repo.dispose());
  const log = (count: number) => repo.git('log', `-${count}`, '--format=%s').split('\n');

  it('applies several commits oldest first, and reverts them newest first', async () => {
    repo.git('checkout', '-qb', 'topic');
    const first = repo.commit('a.txt', '1\n', 'first');
    const second = repo.commit('a.txt', '2\n', 'second');
    repo.git('checkout', '-q', 'main');
    host.answer({ recordOrigin: true }, {}, { noCommit: true });
    await operations.handle({ type: 'cherryPick', payload: { hashes: [second, first] } });
    expect(host.states[0].list).toEqual([`${first.slice(0, 7)} first`, `${second.slice(0, 7)} second`]);
    expect(log(2)).toEqual(['second', 'first']);
    expect(repo.git('log', '-1', '--format=%b')).toContain(`cherry picked from commit ${second}`);
    await operations.handle({ type: 'revert', payload: { hashes: [repo.git('rev-parse', 'HEAD'), repo.git('rev-parse', 'HEAD~1')] } });
    expect(log(2)).toEqual(['Revert "first"', 'Revert "second"']);
    expect(repo.read('a.txt')).toBe('0\n');
    await operations.handle({ type: 'cherryPick', payload: { hashes: [first] } });
    expect(host.opened).toEqual([UNCOMMITTED]);
    expect(repo.git('status', '--porcelain')).toBe('M  a.txt');
  });

  it('explains empty commits, and finds a sequence between two commits', async () => {
    repo.git('checkout', '-qb', 'topic');
    const same = repo.commit('a.txt', '1\n', 'same');
    const other = repo.commit('b.txt', 'b\n', 'other');
    repo.git('checkout', '-q', 'main');
    repo.commit('a.txt', '1\n', 'same here');
    host.answer({});
    await operations.handle({ type: 'cherryPick', payload: { hashes: [other, same] } });
    expect(shown.at(-1)).toContain('already here. Choose Skip');
    repo.git('commit', '-q', '--allow-empty', '-m', 'done by hand');
    expect(await repo.client.getOperation()).toBe('cherry-pick');
    await operations.handle({ type: 'continueOperation' });
    expect(log(1)).toEqual(['other']);
    expect(await repo.client.getOperation()).toBeUndefined();
  });

  it('asks which side of a merge counts, and takes merges one at a time', async () => {
    repo.git('checkout', '-qb', 'topic');
    const topic = repo.commit('b.txt', 'b\n', 'topic');
    repo.git('checkout', '-q', 'main');
    repo.git('merge', '-q', '--no-ff', '-m', 'merge', 'topic');
    const merge = repo.git('rev-parse', 'HEAD');
    await operations.handle({ type: 'revert', payload: { hashes: [merge, topic] } });
    expect(shown.at(-1)).toContain('one at a time');
    host.answer({});
    await operations.handle({ type: 'revert', payload: { hashes: [merge] } });
    expect(host.states[0].command).toContain('-m 1');
    expect(repo.git('ls-files')).toBe('a.txt');
  });
});
