import * as fs from 'fs';
import * as path from 'path';
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { Operations } from '../operations';
import { ignorePatterns } from '../webview/utils/ignorePatterns';
import { FakeHost, MemoryStorage } from './fakeHost';
import { TestRepo } from './testRepo';
import { resetPrompts, trash } from './vscodeStub';

describe('discarding, ignoring and cleaning up', () => {
  let repo: TestRepo;
  let host: FakeHost;
  let operations: Operations;
  const exists = (name: string) => fs.existsSync(path.join(repo.dir, name));
  const add = (name: string) => {
    fs.mkdirSync(path.dirname(path.join(repo.dir, name)), { recursive: true });
    repo.write(name, 'x\n');
  };

  beforeEach(() => {
    repo = new TestRepo();
    repo.write('.gitignore', '*.log\nbuild/\n');
    repo.commit('a.txt', 'base\n', 'base');
    host = new FakeHost();
    operations = new Operations(repo.client, host, new MemoryStorage());
    resetPrompts();
    trash.available = true;
    trash.received = [];
  });
  afterEach(() => repo.dispose());

  it('never deletes ignored files or other repositories without being asked', async () => {
    ['new/x.txt', 'new/y.txt', 'mixed/x.txt', 'mixed/keep.log', 'outer/z.txt', 'build/out.js'].forEach(add);
    fs.mkdirSync(path.join(repo.dir, 'outer/nested'), { recursive: true });
    repo.git('init', '-q', 'outer/nested');
    add('outer/nested/precious.txt');
    expect(await repo.client.getCleanable(false)).toEqual(['mixed/x.txt', 'new/', 'outer/z.txt']);
    expect(await repo.client.getCleanable(true)).toEqual(['build/', 'mixed/', 'new/', 'outer/z.txt']);
    host.answer({ includeIgnored: false });
    await operations.workingTree.clean();
    expect(host.states[0].list).toEqual(['mixed/x.txt', 'new/', 'outer/z.txt']);
    expect(['new', 'mixed/x.txt', 'outer/z.txt'].some(exists)).toBe(false);
    expect(['mixed/keep.log', 'build/out.js', 'outer/nested/precious.txt', 'a.txt'].every(exists)).toBe(true);
    expect(trash.received).toHaveLength(3);
  });

  it('asks again when there is no recycle bin', async () => {
    add('new.txt');
    trash.available = false;
    const files = (await repo.client.getWorkingTree()).unstaged;
    resetPrompts('Delete');
    await operations.workingTree.discardFiles(files);
    expect(exists('new.txt')).toBe(true);
    resetPrompts('Delete', 'Delete Permanently');
    await operations.workingTree.discardFiles(files);
    expect(exists('new.txt')).toBe(false);
  });

  it('discards tracked changes and deletes untracked files together', async () => {
    repo.write('a.txt', 'changed\n');
    add('new.txt');
    resetPrompts('Discard Changes');
    await operations.workingTree.discardFiles((await repo.client.getWorkingTree()).unstaged);
    expect(repo.read('a.txt')).toBe('base\n');
    expect(exists('new.txt')).toBe(false);
    expect(host.fileChanges).toBe(1);
  });

  it('ignores by name, extension and folder', async () => {
    const special = 'dir [1]/#odd !name.tmp';
    [special, 'dir [1]/other.tmp', 'dir [1]/other.txt'].forEach(add);
    const patterns = ignorePatterns(special).map((p) => p.pattern);
    const left = async () => (await repo.client.getWorkingTree()).unstaged.filter((f) => f.status === 'U').map((f) => f.path);
    await repo.client.ignore(patterns[0]);
    expect(await left()).toEqual(['dir [1]/other.tmp', 'dir [1]/other.txt']);
    await repo.client.ignore(patterns[1]);
    expect(await left()).toEqual(['dir [1]/other.txt']);
    await repo.client.ignore(patterns[2]);
    await repo.client.ignore(patterns[2]);
    expect(await left()).toEqual([]);
    expect(repo.read('.gitignore').split('\n').filter(Boolean)).toHaveLength(5);
    expect(ignorePatterns('.env').map((p) => p.pattern)).toEqual(['/.env']);
  });
});
