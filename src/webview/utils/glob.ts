/** Matches names against a glob where `*` and `?` also match slashes, as in Git's branch patterns. */
export function matchesGlob(name: string, glob: string): boolean {
  const source = glob.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*+/g, '.*').replace(/\?/g, '.');
  return new RegExp(`^${source}$`, 'i').test(name);
}
