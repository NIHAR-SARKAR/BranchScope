import type { GitCommit } from '../../shared/messages';

export type SearchScope = 'message' | 'author' | 'hash' | 'file';

/** Returns the matching commits' hashes, or null when there is nothing to filter by (yet). */
export function searchCommits(
  commits: GitCommit[],
  text: string,
  scope: SearchScope,
  fileMatches: { text: string; hashes: Set<string> } | null
): Set<string> | null {
  const query = text.trim().toLowerCase();
  if (!query) return null;
  if (scope === 'file') {
    // The extension answers file searches; wait for the answer to this one.
    return fileMatches && fileMatches.text === text.trim() ? fileMatches.hashes : null;
  }
  const matches = (commit: GitCommit): boolean => {
    switch (scope) {
      case 'author':
        return commit.author.toLowerCase().includes(query) || commit.email.toLowerCase().includes(query);
      case 'hash':
        return commit.hash.startsWith(query);
      case 'message':
        return commit.message.toLowerCase().includes(query);
    }
  };
  return new Set(commits.filter(matches).map((c) => c.hash));
}
