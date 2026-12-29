export interface BlameCommit {
  hash: string;
  author: string;
  email: string;
  /** Seconds since 1970. */
  time: number;
  summary: string;
  /** The version before this commit, unless the file was new. */
  previous?: { hash: string; path: string };
  /** Changes that are not committed yet. */
  isUncommitted: boolean;
}

export interface BlameLine {
  commit: BlameCommit;
  /** Line number in that commit, counted from 1. */
  originalLine: number;
}

/** Reads `git blame --incremental`, which describes groups of lines in any order. */
export function parseBlame(output: string): BlameLine[] {
  const commits = new Map<string, BlameCommit>();
  const lines: BlameLine[] = [];
  let commit: BlameCommit | undefined;
  for (const line of output.split('\n')) {
    const group = line.match(/^([0-9a-f]{40,64}) (\d+) (\d+) (\d+)$/);
    if (group) {
      const [hash, original, first, count] = [group[1], Number(group[2]), Number(group[3]), Number(group[4])];
      commit = commits.get(hash) ?? { hash, author: '', email: '', time: 0, summary: '', isUncommitted: /^0+$/.test(hash) };
      commits.set(hash, commit);
      for (let i = 0; i < count; i++) lines[first - 1 + i] = { commit, originalLine: original + i };
      continue;
    }
    if (!commit) continue;
    const space = line.indexOf(' ');
    const value = line.slice(space + 1);
    switch (line.slice(0, space)) {
      case 'author':
        commit.author = value;
        break;
      case 'author-mail':
        commit.email = value.replace(/^<|>$/g, '');
        break;
      case 'author-time':
        commit.time = Number(value);
        break;
      case 'summary':
        commit.summary = value;
        break;
      case 'previous':
        commit.previous = { hash: value.slice(0, value.indexOf(' ')), path: unquote(value.slice(value.indexOf(' ') + 1)) };
        break;
    }
  }
  return lines;
}

/** Git puts unusual names in quotes, with their bytes as octal numbers. */
export function unquote(name: string): string {
  if (!name.startsWith('"')) return name;
  const named: Record<string, number> = { a: 7, b: 8, t: 9, n: 10, v: 11, f: 12, r: 13 };
  const bytes: Buffer[] = [];
  for (const [part, octal, escaped] of name.slice(1, -1).matchAll(/\\([0-7]{3})|\\(.)|[^\\]+/g)) {
    if (octal) bytes.push(Buffer.from([parseInt(octal, 8)]));
    else if (escaped) bytes.push(Buffer.from(named[escaped] !== undefined ? [named[escaped]] : escaped));
    else bytes.push(Buffer.from(part));
  }
  return Buffer.concat(bytes).toString('utf8');
}
