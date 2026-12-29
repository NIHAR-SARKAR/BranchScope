import { describe, expect, it } from 'vitest';
import { buildPullRequestUrl } from '../git/remoteUrl';
import { Reviews } from '../reviews';
import type { ChangedFile } from '../shared/messages';
import { buildFileTree } from '../webview/utils/fileTree';
import { matchesGlob } from '../webview/utils/glob';
import { createTokenizer, defaultIssueLinks } from '../webview/utils/richText';
import { findAncestors, findRelative } from '../webview/utils/rows';

describe('commit message formatting', () => {
  const tokenize = createTokenizer({ markdown: true, emoji: true, issueLinks: defaultIssueLinks('https://github.com/o/r') });

  it('formats Markdown, emoji and links', () => {
    expect(tokenize(':bug: fix `a*b*c` in **core**, see #12.')).toEqual([
      { text: '🐛 fix ' },
      { text: 'a*b*c', style: 'code' },
      { text: ' in ' },
      { text: 'core', style: 'bold' },
      { text: ', see ' },
      { text: '#12', href: 'https://github.com/o/r/issues/12' },
      { text: '.' },
    ]);
    expect(tokenize('(https://x.org/a?b=1).')[1]).toEqual({ text: 'https://x.org/a?b=1', href: 'https://x.org/a?b=1' });
  });

  it('leaves ordinary text alone', () => {
    for (const text of ['snake_case_name', '2 * 3 * 4', 'a:b:c', ':constructor:', 'x#1', '**']) {
      expect(tokenize(text)).toEqual([{ text }]);
    }
  });

  it('ignores broken patterns and links that do not lead to the web', () => {
    const custom = createTokenizer({
      markdown: false,
      emoji: false,
      issueLinks: [{ pattern: '(', url: 'x' }, { pattern: '', url: 'https://x' }, { pattern: 'ABC-(\\d+)', url: 'command:run?$1' }],
    });
    expect(custom('see ABC-1').every((t) => !t.href)).toBe(true);
  });
});

describe('file tree', () => {
  it('groups files and joins folders without files of their own', () => {
    const file = (path: string) => ({ path }) as ChangedFile;
    const tree = buildFileTree([file('src/web/ui/a.ts'), file('src/web/ui/b.ts'), file('src/web/c.ts'), file('d.ts')]);
    expect(tree.files.map((f) => f.path)).toEqual(['d.ts']);
    expect(tree.folders.map((f) => f.name)).toEqual(['src/web']);
    expect(tree.folders[0].folders.map((f) => [f.name, f.path, f.files.length])).toEqual([['ui', 'src/web/ui', 2]]);
  });
});

describe('branch patterns', () => {
  it('matches globs and nothing else', () => {
    expect(matchesGlob('feature/a/b', 'feature/*')).toBe(true);
    expect(matchesGlob('origin/feature/a', 'feature/*')).toBe(false);
    expect(matchesGlob('v1x2', 'v1.2')).toBe(false);
  });
});

describe('moving through history', () => {
  const rows = [
    { hash: 'merge', parents: ['main', 'topic'] },
    { hash: 'topic', parents: ['base'] },
    { hash: 'main', parents: ['base'] },
    { hash: 'base', parents: ['unloaded'] },
  ];
  it('follows the branch, or the alternative one', () => {
    expect(findRelative(rows, 'merge', 'parent', false)).toBe('main');
    expect(findRelative(rows, 'merge', 'parent', true)).toBe('topic');
    expect(findRelative(rows, 'base', 'child', true)).toBe('main');
    expect(findRelative(rows, 'topic', 'child', false)).toBe('merge');
    expect(findRelative(rows, 'base', 'parent', false)).toBeUndefined();
  });
  it('finds the ancestors of a commit', () => {
    expect(findAncestors(rows, 'main').has('topic')).toBe(false);
    expect(findAncestors(rows, 'main').has('base')).toBe(true);
  });
});

describe('pull request address', () => {
  it.each([
    ['git@github.com:o/r.git', '', 'https://github.com/o/r/compare/feat%2Fx?expand=1'],
    ['https://gitlab.com/o/r', '', 'https://gitlab.com/o/r/-/merge_requests/new?merge_request%5Bsource_branch%5D=feat%2Fx'],
    ['https://t@bitbucket.org/o/r.git', '', 'https://bitbucket.org/o/r/pull-requests/new?source=feat%2Fx'],
    ['ssh://git@code.example.com/o/r', '${repoUrl}/pr?from=${branch}', 'https://code.example.com/o/r/pr?from=feat%2Fx'],
  ])('%s', (remote, template, expected) => {
    expect(buildPullRequestUrl(remote, 'feat/x', template)).toBe(expected);
  });
});

describe('code reviews', () => {
  it('remembers progress per repository and forgets old reviews', async () => {
    const data = new Map<string, unknown>();
    const storage = {
      get: <T>(key: string) => data.get(key) as T | undefined,
      update: async (key: string, value: unknown) => void data.set(key, value),
    };
    let now = 0;
    const reviews = new Reviews(storage, () => now);
    await reviews.start('/a', 'h1', ['x', 'y']);
    await reviews.setReviewed('/a', 'h1', 'x', true);
    expect(new Reviews(storage, () => now).remaining('/a', 'h1')).toEqual(['y']);
    expect(reviews.remaining('/b', 'h1')).toBeNull();
    await reviews.setReviewed('/a', 'h1', 'x', false);
    expect(reviews.remaining('/a', 'h1')).toEqual(['y', 'x']);
    now = 91 * 24 * 60 * 60 * 1000;
    expect(reviews.remaining('/a', 'h1')).toBeNull();
  });
});
