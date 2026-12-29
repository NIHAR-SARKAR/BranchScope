import * as fs from 'fs';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { buildTodo } from '../git/gitHistory';
import type { RebaseAction, RebasePlan, RebaseStep } from '../shared/messages';
import { groupSteps, joinMessages, stepsError } from '../shared/rebase';
import { TestRepo } from './testRepo';

const step = (hash: string, action: RebaseAction = 'pick', message?: string): RebaseStep => ({ hash, action, message });

describe('rebase steps', () => {
  const commits = ['a', 'b', 'c', 'd'].map((hash) => ({ hash, shortHash: hash, author: '', date: '', message: `${hash} subject\n\nbody`, branches: hash === 'c' ? ['topic'] : [] }));

  it('joins squashed commits, past dropped ones, with the commit above', () => {
    const steps = [step('a'), step('b', 'drop'), step('c', 'squash'), step('d', 'fixup')];
    const [group, ...others] = groupSteps(steps);
    expect(others).toEqual([]);
    expect(group.followers.map((f) => f.hash)).toEqual(['c', 'd']);
    expect(joinMessages(group, new Map(commits.map((c) => [c.hash, c])))).toBe('a subject\n\nbody\n\nc subject\n\nbody');
  });

  it('writes messages and branches after the whole group', () => {
    const messages: string[] = [];
    const file = (message: string) => `it's/${messages.push(message)}`;
    expect(buildTodo([step('b', 'edit', 'Joined'), step('c', 'squash'), step('a', 'fixup'), step('d', 'reword', 'D')], commits, true, file).split('\n')).toEqual([
      'edit b b subject',
      'fixup c c subject',
      'fixup a a subject',
      "exec git commit --amend --allow-empty -q -F 'it'\\''s/1'",
      'update-ref refs/heads/topic',
      'pick d d subject',
      "exec git commit --amend --allow-empty -q -F 'it'\\''s/2'",
      '',
    ]);
    expect(messages).toEqual(['Joined', 'D']);
    // An unchanged message needs no command.
    expect(buildTodo([step('a', 'reword')], commits, false, file)).toBe('pick a a subject\n');
  });

  it('refuses steps that cannot work', () => {
    expect(stepsError([step('a', 'drop'), step('b', 'fixup')], true)).toContain('no earlier one');
    expect(stepsError([step('a', 'drop')], false)).toContain('at least one');
    expect(stepsError([step('a', 'drop')], true)).toBeUndefined();
    expect(stepsError([step('a', 'reword', ' ')], true)).toContain('Enter a message');
  });
});

describe('interactive rebase', () => {
  let repo: TestRepo;
  let hashes: Record<string, string>;
  const options = { autostash: false, moveBranches: false };
  const log = (format = '%s', ref = 'HEAD') => repo.git('log', '--reverse', `--format=${format}`, ref);

  beforeEach(() => {
    repo = new TestRepo();
    hashes = {};
    for (const name of ['one', 'two', 'three', 'four']) hashes[name] = repo.commit(`${name}.txt`, `${name}\n`, `${name} ü "$x" \`y\``, '#1 body');
  });
  afterEach(() => repo.dispose());

  const plan = (from: string): Promise<RebasePlan> => repo.client.getRebasePlan({ commit: hashes[from] });

  it('reorders, squashes, rewords and drops, starting with the first commit', async () => {
    const steps = [step(hashes.three, 'reword', "It's #3\n\n#not a comment\n\\back\\slash $HOME"), step(hashes.one), step(hashes.four, 'squash', undefined), step(hashes.two, 'drop')];
    steps[1].message = 'Joined';
    await repo.client.rebaseSteps(await plan('one'), steps, options);
    expect(repo.git('log', '-1', '--format=%B', 'HEAD~1')).toBe("It's #3\n\n#not a comment\n\\back\\slash $HOME");
    expect(log()).toBe("It's #3\nJoined");
    expect(repo.git('ls-files')).toBe('four.txt\none.txt\nthree.txt');
    await repo.client.cleanUpRebase();
    expect(fs.existsSync(path.join(repo.dir, '.git', 'branchscope-rebase'))).toBe(false);
  });

  it('moves other branches along, but only when asked', async () => {
    repo.git('branch', 'lower', hashes.three);
    repo.git('config', 'rebase.updateRefs', 'true');
    const steps = ['two', 'three', 'four'].map((n) => step(hashes[n]));
    steps[0] = step(hashes.two, 'reword', 'TWO');
    await repo.client.rebaseSteps(await plan('two'), steps, options);
    expect(repo.git('rev-parse', 'lower')).toBe(hashes.three);
    repo.git('reset', '-q', '--hard', hashes.four);
    const again = await plan('two');
    expect(again).toMatchObject({ canMoveBranches: true, branch: 'main', pushed: 0 });
    await repo.client.rebaseSteps(again, steps, { ...options, moveBranches: true });
    expect(repo.git('rev-parse', 'lower')).toBe(repo.git('rev-parse', 'HEAD~1'));
    expect(log('%s', 'lower').split('\n')[1]).toBe('TWO');
  });

  it('stops at a commit to edit, and adds staged changes to it', async () => {
    const steps = [step(hashes.two, 'edit'), step(hashes.three), step(hashes.four)];
    await repo.client.rebaseSteps(await plan('two'), steps, options);
    expect(await repo.client.getStatus()).toMatchObject({ operation: 'rebase', rebase: { step: 1, total: 3, isEditing: true } });
    repo.write('two.txt', 'edited\n');
    repo.git('add', '.');
    await repo.client.finishOperation('rebase', 'continue');
    expect(repo.git('show', 'HEAD~2:two.txt')).toBe('edited');
    expect(log().split('\n')).toHaveLength(4);
  });

  it('keeps the new message when a conflict interrupts the rebase', async () => {
    const more = repo.commit('one.txt', 'more\n', 'more');
    repo.commit('one.txt', 'even more\n', 'even more');
    const current = await repo.client.getRebasePlan({ commit: more });
    const steps = [step(current.commits[1].hash, 'reword', 'Now first'), step(more, 'drop')];
    await expect(repo.client.rebaseSteps(current, steps, options)).rejects.toThrow('could not apply');
    repo.write('one.txt', 'resolved\n');
    repo.git('add', '.');
    await repo.client.finishOperation('rebase', 'continue');
    expect(repo.git('log', '-1', '--format=%s')).toBe('Now first');
  });

  it('refuses merges, foreign commits and outdated plans', async () => {
    const old = await plan('three');
    repo.commit('five.txt', '5', 'five');
    await expect(repo.client.rebaseSteps(old, old.commits.map((c) => step(c.hash)), options)).rejects.toThrow('changed in the meantime');
    await expect(repo.client.rebaseSteps(await plan('three'), [step(hashes.three)], options)).rejects.toThrow('changed in the meantime');
    repo.git('checkout', '-qb', 'side', hashes.one);
    const foreign = repo.commit('side.txt', 's', 'side');
    repo.git('checkout', '-q', 'main');
    await expect(repo.client.getRebasePlan({ commit: foreign })).rejects.toThrow('not on the checked-out branch');
    repo.git('merge', '-q', '--no-edit', 'side');
    await expect(plan('three')).rejects.toThrow('merge among them');
  });

  it('plans a rebase onto another branch and counts pushed commits', async () => {
    const remote = new TestRepo(true);
    try {
      repo.git('branch', 'base', hashes.two);
      repo.git('remote', 'add', 'origin', remote.dir);
      repo.git('push', '-q', 'origin', `${hashes.three}:refs/heads/main`);
      const result = await repo.client.getRebasePlan({ onto: 'refs/heads/base', name: 'base' });
      expect(result).toMatchObject({ base: hashes.two, name: 'base', pushed: 1 });
      expect(result.commits.map((c) => c.hash)).toEqual([hashes.three, hashes.four]);
    } finally {
      remote.dispose();
    }
  });
});
