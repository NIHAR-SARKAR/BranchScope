import { describe, expect, it } from 'vitest';
import { buildRemoteCommitUrl } from '../git/remoteUrl';
import type { GitCommit } from '../shared/messages';
import { formatDate } from '../webview/utils/dateFormatter';
import { createMatcher, type Searchable, type SearchScope } from '../shared/search';
import { collapsedNodes, collapseRuns } from '../webview/utils/collapse';
import { adjacentNodes } from '../webview/utils/graphLayout';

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
    { hash: 'aaa1f00d', message: 'Fix login bug', author: 'Ann', email: 'ann@x', refs: [{ fullName: '', name: 'fix/login', type: 'remote', remote: 'origin' }], body: 'Closes the door' },
    { hash: 'bbb2f00d', message: 'Add aaa1 login', author: 'Bob', email: 'bob@x', refs: [] },
  ] as Searchable[];
  const find = (text: string, scope: SearchScope = 'all', isRegex = false) => {
    const matches = createMatcher(text, scope, isRegex);
    return matches && commits.filter(matches).map((c) => c.author);
  };

  it.each<[string, SearchScope, string[]]>([
    ['AAA1', 'message', ['Bob']],
    ['AAA1', 'hash', ['Ann']],
    ['AAA1', 'all', ['Ann', 'Bob']],
    ['bob@', 'author', ['Bob']],
    ['login ann', 'all', ['Ann']],
    ['login -ann', 'all', ['Bob']],
    ['"login bug"', 'all', ['Ann']],
    ['-"login bug"', 'all', ['Bob']],
    ['"bug login"', 'all', []],
    ['origin/fix', 'all', ['Ann']],
    ['door', 'message', ['Ann']],
    ['f00d', 'all', []],
    ['"login', 'all', ['Ann', 'Bob']],
  ])('finds %s in %s', (text, scope, expected) => {
    expect(find(text, scope)).toEqual(expected);
  });

  it('uses regular expressions', () => {
    expect(find('^add .* login$', 'message', true)).toEqual(['Bob']);
    expect(find('^bbb', 'hash', true)).toEqual(['Bob']);
    expect(() => find('(a', 'all', true)).toThrow();
  });

  it('has nothing to compare without text, or when git has to search', () => {
    expect(find(' ')).toBeUndefined();
    expect(find('"')).toBeUndefined();
    expect(find('a', 'file')).toBeUndefined();
    expect(find('a', 'code')).toBeUndefined();
  });
});

describe('collapsing', () => {
  const row = (hash: string, parents: string[], change: Partial<GitCommit> = {}) => ({ hash, parents, refs: [], message: hash, ...change }) as unknown as GitCommit;
  const label = { refs: [{ fullName: 'refs/heads/x', name: 'x', type: 'head' as const }] };

  it('keeps labels, merges, branch points and the ends of the history', () => {
    const rows = [
      row('tip', ['a'], label), row('a', ['b']), row('b', ['merge']), row('merge', ['c', 's1']),
      row('s1', ['s2']), row('s2', ['fork']), row('c', ['d']), row('d', ['fork']), row('fork', ['e']), row('e', ['f']), row('f', ['root']), row('root', []),
    ];
    const collapsed = collapseRuns(rows, new Set());
    expect(collapsed.rows.map((r) => r.hash)).toEqual(['tip', 'run:a', 'merge', 'run:s1', 'run:c', 'fork', 'run:e', 'root']);
    expect(collapsedNodes(collapsed)).toEqual([
      { hash: 'tip', parents: ['run:a'] }, { hash: 'run:a', parents: ['merge'] }, { hash: 'merge', parents: ['run:c', 'run:s1'] },
      { hash: 'run:s1', parents: ['fork'] }, { hash: 'run:c', parents: ['fork'] }, { hash: 'fork', parents: ['run:e'] },
      { hash: 'run:e', parents: ['root'] }, { hash: 'root', parents: [] },
    ]);
    expect(collapsed.rows[1]).toMatchObject({ message: '2 commits', run: ['a', 'b'] });
    expect(collapseRuns(rows, new Set(['a'])).rows.map((r) => r.hash).slice(0, 4)).toEqual(['tip', 'a', 'b', 'merge']);
  });

  it('handles branches whose commits are mixed by date', () => {
    const rows = [row('t', ['a1', 'b1'], label), row('a1', ['a2']), row('b1', ['b2']), row('a2', ['z']), row('b2', ['z']), row('z', [])];
    expect(collapseRuns(rows, new Set()).rows.map((r) => r.hash)).toEqual(['t', 'run:a1', 'run:b1', 'z']);
  });

  it('draws lines in a list only between commits that belong together', () => {
    expect(adjacentNodes([row('a', ['b']), row('b', ['c']), row('d', ['e'])])).toEqual([
      { hash: 'a', parents: ['b'] }, { hash: 'b', parents: [] }, { hash: 'd', parents: [] },
    ]);
  });
});
