/** Characters with a meaning in .gitignore files. */
const escape = (text: string) => text.replace(/[\\*?[\]]/g, '\\$&').replace(/ $/, '\\ ');

/** Ways to ignore an untracked file, from the narrowest to the widest. */
export function ignorePatterns(path: string): { label: string; pattern: string }[] {
  const parts = path.split('/').filter(Boolean);
  const isFolder = path.endsWith('/');
  const name = parts[parts.length - 1];
  const extension = isFolder ? undefined : name.match(/[^.](\.[^.]+)$/)?.[1];
  const folder = parts.slice(0, -1).join('/');
  return [
    { label: `Ignore "${name}"`, pattern: `/${escape(parts.join('/'))}${isFolder ? '/' : ''}` },
    ...(extension ? [{ label: `Ignore All *${extension} Files`, pattern: `*${escape(extension)}` }] : []),
    ...(folder ? [{ label: `Ignore Folder "${folder}"`, pattern: `/${escape(folder)}/` }] : []),
  ];
}
