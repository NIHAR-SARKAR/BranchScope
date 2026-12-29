import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Dialogs } from '../dialogs';
import { fetchArgs, formatCommand, mergeArgs, pullArgs, pushArgs } from '../git/commands';
import { Operations } from '../operations';
import { UNCOMMITTED, type ExtToWebMessage } from '../shared/messages';
import { FakeHost, MemoryStorage } from './fakeHost';
import { TestRepo } from './testRepo';
import { resetPrompts, shown } from './vscodeStub';

describe('dialogs', () => {
  const dialog = {
    title: 'T',
    action: 'Go',
    fields: [{ kind: 'text' as const, name: 'name', label: 'Name', value: '' }],
    check: ({ name }: Record<string, unknown>) => (name ? { command: `git ${name}` } : { error: '' }),
  };

  it('checks every change, and closes only with valid values', async () => {
    const posted: ExtToWebMessage[] = [];
    const dialogs = new Dialogs((m) => posted.push(m));
    const answer = dialogs.ask(dialog);
    expect(posted[0]).toEqual({ type: 'dialog', payload: { id: 1, spec: { title: 'T', action: 'Go', fields: dialog.fields }, state: { error: '' } } });
    dialogs.handle({ type: 'dialogConfirmed', payload: { id: 1, values: { name: '' } } });
    dialogs.handle({ type: 'dialogChanged', payload: { id: 1, values: { name: 'x' } } });
    expect(posted.slice(1).map((m) => m.type)).toEqual(['dialogState', 'dialogState']);
    dialogs.handle({ type: 'dialogConfirmed', payload: { id: 1, values: { name: 'x' } } });
    expect(await answer).toEqual({ name: 'x' });
  });

  it('cancels a dialog that is replaced by another', async () => {
    const dialogs = new Dialogs(() => undefined);
    const first = dialogs.ask(dialog);
    const second = dialogs.ask(dialog);
    expect(await first).toBeUndefined();
    dialogs.handle({ type: 'dialogCancelled', payload: { id: 1 } });
    dialogs.handle({ type: 'dialogConfirmed', payload: { id: 2, values: { name: 'y' } } });
    expect(await second).toEqual({ name: 'y' });
  });

  it('shows the commands it runs', () => {
    expect(formatCommand(mergeArgs('refs/heads/x', { mode: 'no-ff', message: 'Say "hi"' }))).toBe('git merge --no-ff -m "Say \\"hi\\"" refs/heads/x');
    expect(mergeArgs('x', { noCommit: true })).toEqual(['merge', '--no-ff', '--no-commit', '--no-edit', 'x']);
    expect(mergeArgs('x', { mode: 'squash', noCommit: true, message: 'ignored' })).toEqual(['merge', '--squash', 'x']);
    expect(pushArgs({ remote: 'o', branch: 'a', remoteBranch: 'b', force: true, tags: true })).toEqual(['push', '--force-with-lease', '--tags', 'o', 'refs/heads/a:refs/heads/b']);
    expect(pullArgs({ from: { remote: 'o', name: 'a' }, mode: 'rebase' })).toEqual(['pull', '--rebase', 'o', 'refs/heads/a']);
    expect(fetchArgs({ remote: 'o', pruneTags: true })).toEqual(['fetch', '--prune', '--prune-tags', 'o']);
    expect(() => mergeArgs('--evil')).toThrow('Invalid name');
  });
});

describe('options', () => {
  let repo: TestRepo;
  let host: FakeHost;
  let operations: Operations;
  const branch = (name: string) => ({ fullName: `refs/heads/${name}`, name, type: 'head' as const });

  beforeEach(() => {
    repo = new TestRepo();
    repo.commit('a.txt', 'base\n', 'base');
    host = new FakeHost();
    operations = new Operations(repo.client, host, new MemoryStorage());
    resetPrompts();
  });
  afterEach(() => repo.dispose());

  it('merges in every way', async () => {
    repo.git('checkout', '-qb', 'topic');
    repo.commit('b.txt', 'b', 'topic work');
    repo.git('checkout', '-q', 'main');
    const merge = async (values: Record<string, string | boolean>) => {
      repo.git('reset', '-q', '--hard', 'topic~1');
      host.answer(values);
      await operations.handle({ type: 'mergeBranch', payload: { ref: branch('topic') } });
      return repo.git('log', '-1', '--format=%s');
    };
    expect(await merge({ mode: 'no-ff', message: 'My merge' })).toBe('My merge');
    expect(await merge({ mode: 'ff-only' })).toBe('topic work');
    expect(host.opened).toEqual([]);
    expect(await merge({ mode: 'squash' })).toBe('base');
    expect(host.opened).toEqual([UNCOMMITTED]);
    expect((await repo.client.getWorkingTree()).preparedMessage).toContain('topic work');
    expect(await merge({ noCommit: true })).toBe('base');
    expect(await repo.client.getOperation()).toBe('merge');
    expect(shown).toEqual([]);
  });

  it('names the branch in the message, unless a tag has the same name', async () => {
    repo.git('checkout', '-qb', 'topic');
    repo.commit('b.txt', 'b', 'topic work');
    repo.git('checkout', '-q', 'main');
    const merge = async () => {
      host.answer({ mode: 'no-ff' });
      await operations.handle({ type: 'mergeBranch', payload: { ref: branch('topic') } });
      return repo.git('log', '-1', '--format=%s');
    };
    expect(await merge()).toBe("Merge branch 'topic'");
    repo.git('reset', '-q', '--hard', 'HEAD~1');
    repo.git('tag', 'topic', 'main');
    expect(await merge()).toBe("Merge branch 'refs/heads/topic'");
  });

  it('creates a branch with or without checking it out', async () => {
    host.answer({ name: 'one', checkout: false }, { name: 'two' });
    await operations.handle({ type: 'createBranch', payload: { hash: repo.git('rev-parse', 'HEAD') } });
    expect(await repo.client.getCurrentBranch()).toBe('main');
    await operations.handle({ type: 'createBranch', payload: { hash: repo.git('rev-parse', 'HEAD') } });
    expect(await repo.client.getCurrentBranch()).toBe('two');
    expect(repo.git('branch', '--list', 'one')).not.toBe('');
  });

  it('publishes a branch, then pushes without asking', async () => {
    const remote = new TestRepo(true);
    try {
      repo.git('remote', 'add', 'origin', remote.dir);
      repo.git('tag', 'v1');
      host.answer({ tags: true });
      await operations.handle({ type: 'push' });
      expect(remote.git('for-each-ref', '--format=%(refname:short)')).toBe('main\nv1');
      repo.commit('b.txt', 'b', 'more');
      await operations.handle({ type: 'push' });
      expect(host.dialogs).toHaveLength(1);
      expect(remote.git('log', '-1', '--format=%s', 'main')).toBe('more');
    } finally {
      remote.dispose();
    }
  });

  it('asks how to pull when both sides have commits', async () => {
    const remote = new TestRepo(true);
    try {
      repo.git('remote', 'add', 'origin', remote.dir);
      repo.git('push', '-q', '-u', 'origin', 'main');
      repo.commit('b.txt', 'b', 'theirs');
      repo.git('push', '-q');
      repo.git('reset', '-q', '--hard', 'HEAD~1');
      repo.commit('c.txt', 'c', 'mine');
      // Whatever the developer's own configuration says.
      repo.git('config', 'pull.ff', 'only');
      host.answer({ mode: 'rebase' });
      await operations.handle({ type: 'pullWithOptions' });
      expect(host.dialogs[0].fields.slice(0, 2).map((f) => f.value)).toEqual(['origin', 'main']);
      expect(repo.git('log', '--format=%s')).toBe('mine\ntheirs\nbase');
    } finally {
      remote.dispose();
    }
  });

  it('stashes with options', async () => {
    repo.write('a.txt', 'staged\n');
    repo.git('add', '.');
    repo.write('new.txt', 'x');
    host.answer({ message: 'wip', includeUntracked: false, keepStaged: true });
    await operations.handle({ type: 'stashChanges' });
    expect((await repo.client.getStashes())[0].message).toBe('On main: wip');
    expect((await repo.client.getWorkingTree()).staged.map((f) => f.path)).toEqual(['a.txt']);
    expect(repo.read('new.txt')).toBe('x');
  });
});
