import { describe, expect, it } from 'vitest';
import { buildRemoteCommitUrl } from '../git/remoteUrl';
import type { GitCommit } from '../shared/messages';
import { formatDate } from '../webview/utils/dateFormatter';
import { searchCommits } from '../webview/utils/search';

describe('remote commit address', () => {
  it.each([
    ['git@github.com:o/r.git', 'https://github.com/o/r/commit/abc'],
    ['git@github.com:o/r', 'https://github.com/o/r/commit/abc'],
    ['ssh://git@github.com:22/o/r.git', 'https://github.com/o/r/commit/abc'],
    ['https://user:TOKEN@github.com/o/r.git', 'https://github.com/o/r/commit/abc'],
    ['git@gitlab.example.com:group/sub/r.git', 'https://gitlab.example.com/group/sub/r/-/commit/abc'],
    ['https://bitbucket.org/o/r.git', 'https://bitbucket.org/o/r/commits/abc'],
    ['http://localhost:3000/o/r.git', 'http://localhost:3000/o/r/commit/abc'],
    ['C:\\repos\\r', undefined],
    ['C:/repos/r', undefined],
    ['/srv/git/r.git', undefined],
    ['file:///srv/git/r.git', undefined],
  ])('%s', (remote, expected) => {
    expect(buildRemoteCommitUrl(remote, 'abc')).toBe(expected);
  });
});

describe('dates', () => {
  const now = new Date('2024-01-10T00:00:00Z');
  it('formats relative and ISO dates', () => {
    expect(formatDate('2024-01-09T00:00:00Z', 'relative', now)).toBe('1 day ago');
    expect(formatDate('2024-01-09T20:00:00Z', 'relative', now)).toBe('4 hours ago');
    expect(formatDate('2024-01-09T20:05:00+05:30', 'iso', now)).toBe('2024-01-09 20:05');
  });
});

describe('search', () => {
  const commits = [
    { hash: 'aaa1', message: 'Fix bug', author: 'Ann', email: 'ann@x' },
    { hash: 'bbb2', message: 'Add aaa', author: 'Bob', email: 'bob@x' },
  ] as GitCommit[];
  const find = (text: string, scope: Parameters<typeof searchCommits>[2], files: Parameters<typeof searchCommits>[3] = null) => {
    const result = searchCommits(commits, text, scope, files);
    return result && [...result];
  };

  it('searches the chosen field', () => {
    expect(find(' ', 'message')).toBeNull();
    expect(find('AAA', 'message')).toEqual(['bbb2']);
    expect(find('AAA', 'hash')).toEqual(['aaa1']);
    expect(find('bob', 'author')).toEqual(['bbb2']);
  });

  it('waits for the answer to the current file search', () => {
    expect(find('new', 'file', { text: 'old', hashes: new Set(['aaa1']) })).toBeNull();
    expect(find('new', 'file', { text: 'new', hashes: new Set(['aaa1']) })).toEqual(['aaa1']);
  });
});
