import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Operations } from '../operations';
import type { WebToExtMessage } from '../shared/messages';
import { FakeHost, MemoryStorage } from './fakeHost';
import { TestRepo } from './testRepo';
import { resetPrompts, shown } from './vscodeStub';

describe('changing history', () => {
  let repo: TestRepo;
  let host: FakeHost;
  let operations: Operations;
  let one: string, two: string, three: string;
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
    two = repo.commit('two.txt', '2\n', 'two');
    three = repo.commit('three.txt', '3\n', 'three');
    host = new FakeHost();
    operations = new Operations(repo.client, host, new MemoryStorage());
    resetPrompts();
  });
  afterEach(() => repo.dispose());

  it('rewords old and new commits, keeps local changes, and undoes both', async () => {
    repo.write('one.txt', 'local\n');
    host.answer({ message: 'TWO' }, { message: 'THREE' });
    await run({ type: 'reword', payload: { hash: two } });
    expect(log()).toEqual(['one', 'TWO', 'three']);
    expect(await lastUndo()).toBe(`Reword ${two.slice(0, 7)}`);
    repo.git('add', 'one.txt');
    await run({ type: 'reword', payload: { hash: head() } });
    expect(log()).toEqual(['one', 'TWO', 'THREE']);
    // Staged changes must not slip into the reworded commit.
    expect(status()).toBe('M  one.txt');
    await undo();
    await undo();
    expect(head()).toBe(three);
    expect(repo.read('one.txt')).toBe('local\n');
    expect(await lastUndo()).toBeUndefined();
    expect(shown).toHaveLength(1);
  });

  it('combines neighbours only', async () => {
    host.answer({});
    await run({ type: 'combineCommits', payload: { hashes: [three, one] } });
    expect(shown.at(-1)).toContain('follow each other');
    await run({ type: 'combineCommits', payload: { hashes: [two, one] } });
    expect(log()).toEqual(['one', 'three']);
    expect(repo.git('log', '-1', '--format=%B', 'HEAD~1')).toBe('one\n\ntwo');
    await undo();
    expect(head()).toBe(three);
  });

  it('adds staged changes to an older commit, and hands them back on undo', async () => {
    repo.write('two.txt', 'better\n');
    repo.git('add', 'two.txt');
    repo.write('one.txt', 'not staged\n');
    await run({ type: 'fixup', payload: { hash: two } });
    expect(log()).toEqual(['one', 'two', 'three']);
    expect(repo.git('show', 'HEAD~1:two.txt')).toBe('better');
    expect(status()).toBe('M one.txt');
    await undo();
    expect(head()).toBe(three);
    expect(status()).toBe('M one.txt\nM  two.txt');
  });

  it('hands staged changes back when adding them is aborted', async () => {
    const four = repo.commit('two.txt', 'two, later\n', 'four');
    repo.write('two.txt', 'conflicts with four\n');
    repo.git('add', 'two.txt');
    await run({ type: 'fixup', payload: { hash: two } });
    expect(shown.at(-1)).toContain('rebase stopped with 1 conflicted file');
    expect(await lastUndo()).toBeUndefined();
    resetPrompts('Abort');
    await run({ type: 'abortOperation' });
    expect(head()).toBe(four);
    expect(status()).toBe('M  two.txt');
    expect(repo.read('two.txt')).toBe('conflicts with four\n');
    expect(await lastUndo()).toBeUndefined();
  });

  it('drops commits, also the newest one, and undoes it', async () => {
    resetPrompts('Drop Commit', 'Drop Commit');
    await run({ type: 'dropCommit', payload: { hash: two } });
    expect(log()).toEqual(['one', 'three']);
    await run({ type: 'dropCommit', payload: { hash: head() } });
    expect(log()).toEqual(['one']);
    await undo();
    await undo();
    expect(head()).toBe(three);
  });

});
