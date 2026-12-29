import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Operations } from '../operations';
import type { WebToExtMessage } from '../shared/messages';
import { FakeHost, MemoryStorage } from './fakeHost';
import { TestRepo } from './testRepo';
import { resetPrompts, shown } from './vscodeStub';

describe('undo', () => {
  let repo: TestRepo;
  let host: FakeHost;
  let operations: Operations;
  let one: string, three: string;
  const log = (ref = 'HEAD') => repo.git('log', '--reverse', '--format=%s', ref).split('\n');
  const head = () => repo.git('rev-parse', 'HEAD');
  const status = () => repo.git('status', '--porcelain');
  const run = (message: WebToExtMessage) => operations.handle(message);
  const undo = async () => {
    resetPrompts('Undo');
    await run({ type: 'undo' });
  };
  const lastUndo = async () => (await operations.undoHistory.getLast())?.title;

  beforeEach(() => {
    repo = new TestRepo();
    one = repo.commit('one.txt', '1\n', 'one');
    repo.commit('two.txt', '2\n', 'two');
    three = repo.commit('three.txt', '3\n', 'three');
    host = new FakeHost();
    operations = new Operations(repo.client, host, new MemoryStorage());
    resetPrompts();
  });
  afterEach(() => repo.dispose());

  it('undoes every kind of reset without losing local changes', async () => {
    for (const mode of ['soft', 'mixed', 'hard']) {
      host.answer({ mode });
      await run({ type: 'reset', payload: { hash: one } });
      expect(head()).toBe(one);
      if (mode === 'hard') repo.write('one.txt', 'written after the reset\n');
      await undo();
      expect(head()).toBe(three);
      expect(status()).toBe(mode === 'hard' ? 'M one.txt' : '');
    }
  });

  it('refuses to undo when that would overwrite local changes or later commits', async () => {
    resetPrompts('Drop Commit');
    await run({ type: 'dropCommit', payload: { hash: three } });
    repo.write('three.txt', 'new file of mine\n');
    await undo();
    expect(shown.at(-1)).toContain('uncommitted changes are in files');
    expect(repo.read('three.txt')).toBe('new file of mine\n');
    repo.git('add', '.');
    repo.git('commit', '-qm', 'later');
    expect(await lastUndo()).toBeUndefined();
    await undo();
    expect(shown.at(-1)).toContain('nothing to undo');
  });

  it('undoes an amended commit', async () => {
    repo.write('three.txt', 'changed\n');
    repo.git('add', '.');
    await operations.workingTree.commit({ message: 'THREE', amend: true }, [], false);
    expect(log()).toEqual(['one', 'two', 'THREE']);
    await undo();
    expect(head()).toBe(three);
    expect(status()).toBe('M  three.txt');
  });
});
