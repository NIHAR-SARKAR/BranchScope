import * as fs from 'fs';
import * as os from 'os';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Operations } from '../operations';
import { toFileName } from '../operations/patches';
import { UNCOMMITTED, type ChangedFile } from '../shared/messages';
import { FakeHost, MemoryStorage } from './fakeHost';
import { TestRepo } from './testRepo';
import { resetPrompts, shown } from './vscodeStub';

let repo: TestRepo;
let operations: Operations;
let host: FakeHost;

beforeEach(() => {
  repo = new TestRepo();
  host = new FakeHost();
  operations = new Operations(repo.client, host, new MemoryStorage());
  resetPrompts();
});
afterEach(() => repo.dispose());

describe('bisect', () => {
  const makeCommits = (count: number) => Array.from({ length: count }, (_, i) => repo.commit('n.txt', `${i}\n`, `c${i}`));
  const status = async () => (await repo.client.getStatus()).bisect;

  it('finds the first bad commit and goes back afterwards', async () => {
    const commits = makeCommits(6);
    host.answer({});
    await operations.handle({ type: 'startBisect', payload: { good: commits[0], bad: commits[5] } });
    expect(host.states[0].command).toBe(`git bisect start ${commits[5].slice(0, 7)} ${commits[0].slice(0, 7)}`);
    expect(await status()).toMatchObject({ good: [commits[0]], bad: commits[5], start: 'main', remaining: 5 });
    for (let i = 0; i < 5 && !(await status())!.suspects; i++) {
      const isGood = commits.indexOf((await repo.client.getHead())!) < 3;
      await operations.handle({ type: 'markBisect', payload: { verdict: isGood ? 'good' : 'bad' } });
    }
    expect((await status())!.suspects).toEqual([{ hash: commits[3], subject: 'c3' }]);
    expect(host.opened).toEqual([commits[3]]);
    await operations.handle({ type: 'stopBisect' });
    expect(await status()).toBeUndefined();
    expect(await repo.client.getCurrentBranch()).toBe('main');
  });

  it('names all candidates when some could not be tested', async () => {
    const commits = makeCommits(4);
    await repo.client.startBisect(commits[0], commits[3]);
    await operations.handle({ type: 'markBisect', payload: { verdict: 'skip', hash: commits[1] } });
    await operations.handle({ type: 'markBisect', payload: { verdict: 'skip', hash: commits[2] } });
    expect((await status())!.suspects!.map((s) => s.hash)).toEqual([commits[3], commits[2], commits[1]]);
    expect(host.opened).toEqual([]);
    expect(shown.filter((s) => s.startsWith('BranchScope:'))).toEqual([]);
  });

  it('understands other words, and does not stay half started', async () => {
    const commits = makeCommits(3);
    repo.git('bisect', 'start', '--term-old=fast', '--term-new=slow');
    expect(await status()).toEqual({ good: [], skipped: [], start: 'main' });
    await repo.client.markBisect('good', commits[0]);
    await repo.client.markBisect('bad', commits[2]);
    expect(await status()).toMatchObject({ good: [commits[0]], bad: commits[2] });
    await repo.client.stopBisect();
    await expect(repo.client.startBisect(commits[2], commits[0])).rejects.toThrow();
    expect(await status()).toBeUndefined();
  });
});

describe('files from other commits', () => {
  const file = (name: string, status: ChangedFile['status'], oldPath?: string): ChangedFile => ({ path: name, oldPath, status, insertions: 0, deletions: 0 });
  const restore = (from: string | undefined, to: string, f: ChangedFile, side: 'before' | 'after') =>
    operations.handle({ type: 'restoreFile', payload: { from, to, file: f, side } });
  const exists = (name: string) => fs.existsSync(path.join(repo.dir, name));

  it('restores a file to before or after a change', async () => {
    const one = repo.commit('a.txt', '1', 'one');
    const two = repo.commit('a.txt', '2', 'two');
    repo.commit('a.txt', '3', 'three');
    await restore(one, two, file('a.txt', 'M'), 'before');
    expect(repo.read('a.txt')).toBe('1');
    // The restored file is an uncommitted change now, so replacing it needs a confirmation.
    await restore(one, two, file('a.txt', 'M'), 'after');
    expect(repo.read('a.txt')).toBe('1');
    resetPrompts('Replace');
    await restore(one, two, file('a.txt', 'M'), 'after');
    expect(repo.read('a.txt')).toBe('2');
    expect(host.fileChanges).toBe(2);
  });

  it('takes back additions, deletions and renames', async () => {
    const one = repo.commit('old name.txt', 'some text that stays the same\n', 'one');
    repo.git('mv', 'old name.txt', 'new.txt');
    const two = repo.commit('added.txt', 'x', 'two');
    await restore(one, two, file('added.txt', 'A'), 'before');
    expect(exists('added.txt')).toBe(false);
    await restore(one, two, file('new.txt', 'R', 'old name.txt'), 'before');
    expect([exists('new.txt'), exists('old name.txt')]).toEqual([false, true]);
    repo.git('commit', '-qm', 'back');
    await restore(one, two, file('new.txt', 'R', 'old name.txt'), 'after');
    expect([exists('new.txt'), exists('old name.txt')]).toEqual([true, false]);
  });

  it('never replaces an ignored or untracked file without asking', async () => {
    const one = repo.commit('secret.txt', 'old', 'one');
    repo.git('rm', '-q', 'secret.txt');
    repo.commit('.gitignore', 'secret.txt\n', 'ignore');
    repo.write('secret.txt', 'precious');
    await restore(undefined, one, file('secret.txt', 'A'), 'after');
    expect(repo.read('secret.txt')).toBe('precious');
    expect(shown).toEqual(['Replace "secret.txt"?']);
  });

  it('saves a version elsewhere, byte by byte', async () => {
    const hash = repo.commit('a.txt', 'a\r\nb', 'one');
    const target = path.join(repo.dir, 'copy.txt');
    resetPrompts(target);
    await operations.handle({ type: 'saveFileAs', payload: { hash, path: 'a.txt' } });
    expect(repo.read('copy.txt')).toBe('a\r\nb');
  });

  it('goes to a commit by name and says when it is lost', async () => {
    const one = repo.commit('a.txt', '1', 'one');
    const two = repo.commit('a.txt', '2', 'two');
    repo.git('reset', '-q', '--hard', one);
    const opened: unknown[] = [];
    host.open = (hash: string, isLost?: boolean) => void opened.push([hash, isLost]);
    host.answer({ text: ' main ' });
    await operations.handle({ type: 'goToCommit', payload: {} });
    await operations.handle({ type: 'goToCommit', payload: { text: two.slice(0, 9) } });
    await operations.handle({ type: 'goToCommit', payload: { text: 'nowhere' } });
    expect(opened).toEqual([[one, false], [two, true]]);
    expect(shown.at(-1)).toContain('no commit "nowhere"');
  });
});

describe('patches', () => {
  let folder: string;
  beforeEach(() => void (folder = fs.mkdtempSync(path.join(os.tmpdir(), 'branchscope-patch-'))));
  afterEach(() => fs.rmSync(folder, { recursive: true, force: true }));
  const target = () => path.join(folder, 'x.patch');
  const create = async (hashes: string[]) => {
    resetPrompts(target());
    await operations.handle({ type: 'createPatch', payload: { hashes } });
  };
  const apply = async (how: string) => {
    resetPrompts(target());
    host.answer({ how });
    await operations.handle({ type: 'applyPatch' });
  };

  it('turns commits into a patch and back, also with Windows line endings', async () => {
    const base = repo.commit('a.txt', 'a\r\nb\r\n', 'base');
    const one = repo.commit('a.txt', 'a\r\nB\r\n', 'Änderung eins', 'with a body');
    fs.writeFileSync(path.join(repo.dir, 'bin'), Buffer.from([0, 1, 255]));
    const two = repo.commit('b.txt', 'b\n', 'two');
    const tree = repo.git('rev-parse', 'HEAD^{tree}');
    await create([two, one]);
    repo.git('reset', '-q', '--hard', base);
    await apply('commits');
    expect(host.states.at(-1)).toMatchObject({ list: ['a.txt', 'b.txt', 'bin'], error: undefined, warning: undefined });
    expect(repo.git('log', '--format=%s|%b').replace(/\s+/g, ' ')).toContain('Änderung eins|with a body');
    expect(repo.git('rev-parse', 'HEAD^{tree}')).toBe(tree);
  });

  it('includes new files without staging them, and can undo a patch', async () => {
    repo.commit('a.txt', 'a\n', 'base');
    repo.write('a.txt', 'changed\n');
    repo.write('new.txt', 'new\n');
    const before = repo.git('status', '--porcelain');
    await create([]);
    expect(repo.git('status', '--porcelain')).toBe(before);
    await apply('reverse');
    expect(repo.read('a.txt')).toBe('a\n');
    expect(fs.existsSync(path.join(repo.dir, 'new.txt'))).toBe(false);
    await apply('files');
    expect([repo.read('a.txt'), repo.read('new.txt')]).toEqual(['changed\n', 'new\n']);
    expect(host.opened.at(-1)).toBe(UNCOMMITTED);
    // It only describes changes, so there is no author or message to commit it with.
    expect(host.dialogs.at(-1)!.fields[0]).toMatchObject({ options: [{ value: 'files' }, { value: 'reverse' }] });
  });

  it('merges a patch that does not fit, and can be aborted', async () => {
    const base = repo.commit('a.txt', '1\n2\n3\n', 'base');
    const change = repo.commit('a.txt', '1\ntwo\n3\n', 'change');
    await create([change]);
    repo.git('reset', '-q', '--hard', base);
    const other = repo.commit('a.txt', '1\nzwei\n3\n', 'other');
    await apply('commits');
    expect(host.states.at(-1)!.warning).toContain('does not fit');
    expect((await repo.client.getStatus())).toMatchObject({ operation: 'am', conflicts: 1 });
    expect(await repo.client.getWorkingTree()).toMatchObject({ ours: 'main', theirs: 'patch' });
    expect(shown.at(-1)).toContain('The patch stopped with 1 conflicted file');
    await operations.handle({ type: 'applyPatch' });
    expect(shown.at(-1)).toContain('Finish or abort the patch first');
    resetPrompts('Abort');
    await operations.handle({ type: 'abortOperation' });
    expect((await repo.client.getStatus())).toMatchObject({ operation: undefined, head: other });
  });

  it('leaves nothing behind when a patch cannot be merged at all', async () => {
    const base = repo.commit('a.txt', '1\n', 'base');
    await create([repo.commit('a.txt', '2\n', 'change')]);
    fs.writeFileSync(target(), fs.readFileSync(target(), 'utf8').replace(/^index .*/m, 'index 1111111..2222222 100644').replace('\n-1\n', '\n-9\n'));
    repo.git('reset', '-q', '--hard', base);
    await apply('commits');
    expect((await repo.client.getStatus())).toMatchObject({ operation: undefined, conflicts: 0, head: base });
    expect(shown.at(-1)).toMatch(/^BranchScope: /);
  });

  it('makes readable file names', () => {
    expect(toFileName('fix(login): Größe / "x"!')).toBe('fix-login-größe-x');
    expect(toFileName('...')).toBe('changes');
  });
});
