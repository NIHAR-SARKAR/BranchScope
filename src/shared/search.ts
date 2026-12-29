import type { GitCommit } from './messages';

/** Where to look. Files and code can only be searched by Git; everything else is compared here. */
export type SearchScope = 'all' | 'message' | 'author' | 'hash' | 'file' | 'code';

/** What the search looks at. The rest of the message is only known while the whole history is read. */
export type Searchable = Pick<GitCommit, 'hash' | 'message' | 'author' | 'email' | 'refs'> & { body?: string };

export type Matcher = (commit: Searchable) => boolean;

/** Shortest beginning of a hash that is worth comparing; anything less matches by accident. */
const MIN_HASH = 4;

const refName = (ref: GitCommit['refs'][number]) => (ref.remote ? `${ref.remote}/${ref.name}` : ref.name);

function textsOf(commit: Searchable, scope: SearchScope): string[] {
  const message = [commit.message, commit.body ?? ''];
  const author = [commit.author, commit.email];
  switch (scope) {
    case 'message':
      return message;
    case 'author':
      return author;
    case 'all':
      return [...message, ...author, ...commit.refs.map(refName)];
    default:
      return [];
  }
}

/** Splits `Alice -Bob "exact words"` into its terms. */
export function parseTerms(text: string): { text: string; excluded: boolean }[] {
  return [...text.matchAll(/(-?)"([^"]+)"?|(-?)(\S+)/g)]
    .map((m) => ({ text: (m[2] ?? m[4]).toLowerCase(), excluded: (m[1] ?? m[3]) === '-' }))
    .filter((term) => term.text !== '"');
}

/** Returns nothing when there is nothing to look for. Throws when a regular expression is not valid. */
export function createMatcher(text: string, scope: SearchScope, isRegex = false): Matcher | undefined {
  const query = text.trim();
  if (!query || scope === 'file' || scope === 'code') return undefined;
  const isHash = scope === 'all' || scope === 'hash';

  if (isRegex) {
    const expression = new RegExp(query, 'im');
    return (commit) => (scope === 'hash' && expression.test(commit.hash)) || textsOf(commit, scope).some((t) => expression.test(t));
  }

  const terms = parseTerms(query);
  if (terms.length === 0) return undefined;
  const minHash = scope === 'hash' ? 1 : MIN_HASH;
  return (commit) => {
    const texts = textsOf(commit, scope).map((t) => t.toLowerCase());
    return terms.every(({ text: term, excluded }) => {
      const isFound = texts.some((t) => t.includes(term)) || (isHash && term.length >= minHash && commit.hash.startsWith(term));
      return isFound !== excluded;
    });
  };
}
