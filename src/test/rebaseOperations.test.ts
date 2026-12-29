import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Operations } from '../operations';
import { UNCOMMITTED, type WebToExtMessage } from '../shared/messages';
import { FakeHost, MemoryStorage } from './fakeHost';
import { TestRepo } from './testRepo';
import { resetPrompts, shown } from './vscodeStub';

describe('rebase operations', () => {
  let repo: TestRepo;
  let host: FakeHost;
  let operations: Operations;
  let one: string, two: string, three: string;
  const log = (ref = 'HEAD') => repo.git('log', '--reverse', '--format=%s', ref).split('\n');
  const head = () => repo.git('rev-parse', 'HEAD');
  const run = (message: WebToExtMessage) => operations.handle(message);
  const undo = async () => {
    resetPrompts('Undo');
    await run({ type: 'undo' });
  };
  const lastUndo = async () => (await operations.undoHistory.getLast())?.title;

  beforeEach(() => {
    repo = new TestRepo();
    one = repo.commit('one.txt', '1\n', 'one');
    two = repo.commit('two.txt', '2\n', 'two');
    three = repo.commit('three.txt', '3\n', 'three');
    host = new FakeHost();
    operations = new Operations(repo.client, host, new MemoryStorage());
    resetPrompts();
  });
  afterEach(() => repo.dispose());

  it('runs the steps from the editor with conflicts, and undoes them with the branches that moved', async () => {
    repo.git('branch', 'other', two);
    const four = repo.commit('two.txt', 'later\n', 'four');
    await run({ type: 'planRebase', payload: { hash: two } });
    const [plan] = host.plans;
    expect(plan.commits.map((c) => c.message)).toEqual(['two', 'three', 'four']);
    // Changing the order of "two" and "four" makes them conflict.
    const steps = [plan.commits[2], plan.commits[0], plan.commits[1]].map((c) => ({ hash: c.hash, action: 'pick' as const }));
    await run({ type: 'startRebase', payload: { plan, steps, autostash: false, moveBranches: true } });
    expect(host.rebasesStarted).toBe(1);
    for (let i = 0; i < 2; i++) {
      repo.write('two.txt', `resolved ${i}\n`);
      await run({ type: 'continueOperation' });
      expect(host.opened.at(-1)).toBe(UNCOMMITTED);
      repo.git('add', '.');
      await run({ type: 'continueOperation' });
    }
    expect(await repo.client.getOperation()).toBeUndefined();
    expect(log()).toEqual(['one', 'four', 'two', 'three']);
    expect(log('other')).toEqual(['one', 'four', 'two']);
    expect(await lastUndo()).toBe('Rebase 3 commits');
    await undo();
    expect(head()).toBe(four);
    expect(repo.git('rev-parse', 'other')).toBe(two);
  });

  it('rebases onto a branch, setting local changes aside, or opens the editor', async () => {
    repo.git('checkout', '-qb', 'topic', one);
    const topic = repo.commit('topic.txt', 't', 'topic');
    repo.write('topic.txt', 'local');
    const payload = { ref: { fullName: 'refs/heads/main', name: 'main', type: 'head' as const } };
    host.answer({ interactive: true }, {});
    await run({ type: 'rebaseOnto', payload });
    expect(host.plans[0]).toMatchObject({ base: three, name: 'main', branch: 'topic' });
    await run({ type: 'rebaseOnto', payload });
    expect(host.states.at(-1)!.command).toBe('git rebase --autostash main');
    expect(log()).toEqual(['one', 'two', 'three', 'topic']);
    expect(repo.read('topic.txt')).toBe('local');
    await undo();
    expect(head()).toBe(topic);
    expect(repo.read('topic.txt')).toBe('local');
  });

  it('says where local changes are when they conflict with the new history', async () => {
    repo.write('three.txt', 'local\n');
    resetPrompts('Drop Commit');
    await run({ type: 'dropCommit', payload: { hash: three } });
    expect(shown.at(-1)).toContain('safe in the newest stash');
    expect(await repo.client.getStashes()).toHaveLength(1);
  });

  it('forgets a rebase that was finished in a terminal and committed on', async () => {
    await run({ type: 'planRebase', payload: { hash: two } });
    const [plan] = host.plans;
    const steps = plan.commits.map((c, i) => ({ hash: c.hash, action: i === 0 ? ('edit' as const) : ('pick' as const) }));
    await run({ type: 'startRebase', payload: { plan, steps, autostash: false, moveBranches: false } });
    repo.git('commit', '-q', '--amend', '-m', 'edited');
    repo.git('rebase', '--continue');
    expect(await lastUndo()).toBe('Rebase 2 commits');
    await undo();
    expect(head()).toBe(three);
    await run({ type: 'startRebase', payload: { plan, steps, autostash: false, moveBranches: false } });
    repo.git('commit', '-q', '--amend', '-m', 'edited');
    repo.git('rebase', '--continue');
    repo.commit('five.txt', '5', 'five');
    expect(await lastUndo()).toBeUndefined();
  });
});
