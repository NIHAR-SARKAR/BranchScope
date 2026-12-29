import type {
  ChangedFile,
  ConflictFile,
  DiffStats,
  FileStatus,
  GitBranch,
  GitCommit,
  GitCommitDetail,
  GitRef,
  GitStash,
  RebaseCommit,
  ReflogEntry,
  TagDetail,
} from '../shared/messages';

// Every format separates fields with NUL, the one byte that can never appear in
// commit messages, names or paths.

export function logFormat(useMailmap: boolean, withBody = false): string {
  const author = useMailmap ? '%aN%x00%aE' : '%an%x00%ae';
  return `%H%x00%h%x00%P%x00${author}%x00%aI%x00%cI%x00%s${withBody ? '%x00%b' : ''}`;
}
const LOG_FIELDS = 8;

export const DETAIL_FORMAT = '%H%x00%P%x00%cn%x00%ce%x00%cI%x00%G?%x00%b%x00%s%x00%aN%x00%aE%x00%aI';

export const REFLOG_FORMAT = '%H%x00%h%x00%P%x00%gd%x00%gs%x00%s%x00%aN%x00%aE';
const REFLOG_FIELDS = 8;

export const STASH_FORMAT = '%H%x00%P%x00%gs%x00%aI';
const STASH_FIELDS = 4;

export const REBASE_FORMAT = '%H%x00%h%x00%an%x00%aI%x00%B';
const REBASE_FIELDS = 5;

export const TAG_FORMAT = '%(objecttype)%00%(taggername)%00%(taggeremail)%00%(taggerdate:iso-strict)%00%(contents)';

export const REF_FORMAT = [
  '%(refname)',
  '%(objectname)',
  '%(*objectname)',
  '%(symref)',
  '%(HEAD)',
  '%(upstream:short)',
  '%(upstream:track)',
].join('%00');

/** Splits `-z` output into records of `size` fields, ignoring the trailing terminator. */
function records(output: string, size: number): string[][] {
  const fields = output.split('\0');
  const result: string[][] = [];
  for (let i = 0; i + size <= fields.length; i += size) {
    result.push(fields.slice(i, i + size));
  }
  return result;
}

export function parseGitLog(output: string, refs: Map<string, GitRef[]>, withBody = false): (GitCommit & { body?: string })[] {
  return records(output, LOG_FIELDS + (withBody ? 1 : 0)).map(([hash, shortHash, parents, author, email, date, commitDate, message, body]) => ({
    hash,
    shortHash,
    parents: parents.split(' ').filter(Boolean),
    message,
    author,
    email,
    date,
    commitDate,
    refs: refs.get(hash) ?? [],
    ...(withBody ? { body } : {}),
  }));
}

/** Reads `git reflog` with dates instead of numbers, newest first. */
export function parseReflog(output: string, name: string): Omit<ReflogEntry, 'isLost'>[] {
  return records(output, REFLOG_FIELDS).map(([hash, shortHash, parents, selector, action, message, author, email], index) => ({
    name: `${name}@{${index}}`,
    hash,
    shortHash,
    parents: parents.split(' ').filter(Boolean),
    action,
    message,
    author,
    email,
    date: selector.match(/@\{(.*)\}$/)?.[1] ?? '',
  }));
}

export function parseRebaseCommits(output: string): Omit<RebaseCommit, 'branches'>[] {
  return records(output, REBASE_FIELDS).map(([hash, shortHash, author, date, message]) => ({
    hash,
    shortHash,
    author,
    date,
    message: message.trim(),
  }));
}

export function parseCommitHeader(output: string): Omit<GitCommitDetail, 'stats' | 'changedFiles'> {
  const [hash = '', parents = '', committer = '', committerEmail = '', commitDate = '', signature = '', body = '', message = '', author = '', email = '', date = ''] =
    output.split('\0');
  return {
    hash: hash.trim(),
    parents: parents.split(' ').filter(Boolean),
    committer,
    committerEmail,
    commitDate,
    signature: signature || 'N',
    body: body.trim(),
    message,
    author,
    email,
    date: date.trim(),
  };
}

/** Returns undefined for lightweight tags, which carry no information of their own. */
export function parseTag(name: string, output: string): TagDetail | undefined {
  const [type, tagger = '', email = '', date = '', message = ''] = output.split('\0');
  return type === 'tag' ? { name, tagger, email: email.replace(/^<|>$/g, ''), date, message: message.trim() } : undefined;
}

export function parseStashes(output: string): GitStash[] {
  return records(output, STASH_FIELDS).map(([hash, parents, message, date], index) => ({
    index,
    name: `stash@{${index}}`,
    hash,
    base: parents.split(' ')[0],
    message,
    date,
  }));
}

export interface ParsedRefs {
  byCommit: Map<string, GitRef[]>;
  branches: GitBranch[];
  tags: GitRef[];
}

export function parseRefs(output: string, remotes: string[] = []): ParsedRefs {
  const byCommit = new Map<string, GitRef[]>();
  const branches: GitBranch[] = [];
  const tags: GitRef[] = [];

  for (const line of output.split('\n')) {
    if (!line) continue;
    const [fullName, objectHash, peeledHash, symref, head, upstream, track = ''] = line.split('\0');
    // Symbolic refs such as origin/HEAD only repeat another branch.
    if (symref) continue;

    // Annotated tags point at a tag object; the peeled hash is the commit.
    const hash = peeledHash || objectHash;
    let ref: GitRef;
    if (fullName.startsWith('refs/heads/')) {
      ref = { fullName, name: fullName.slice('refs/heads/'.length), type: 'head' };
    } else if (fullName.startsWith('refs/remotes/')) {
      ref = { fullName, type: 'remote', ...splitRemote(fullName.slice('refs/remotes/'.length), remotes) };
    } else if (fullName.startsWith('refs/tags/')) {
      ref = { fullName, name: fullName.slice('refs/tags/'.length), type: 'tag' };
    } else {
      continue;
    }

    const existing = byCommit.get(hash);
    if (existing) existing.push(ref);
    else byCommit.set(hash, [ref]);

    if (ref.type === 'tag') {
      tags.push(ref);
    } else {
      branches.push({
        ...ref,
        type: ref.type,
        hash,
        current: head === '*',
        upstream: upstream || undefined,
        ahead: parseTrack(track, 'ahead'),
        behind: parseTrack(track, 'behind'),
      });
    }
  }
  return { byCommit, branches, tags };
}

/** Remote names may contain slashes, so prefer the longest configured remote that matches. */
function splitRemote(shortName: string, remotes: string[]): { name: string; remote: string } {
  const known = remotes
    .filter((r) => shortName.startsWith(`${r}/`))
    .sort((a, b) => b.length - a.length)[0];
  const remote = known ?? shortName.split('/')[0];
  return { remote, name: shortName.slice(remote.length + 1) };
}

function parseTrack(track: string, direction: 'ahead' | 'behind'): number {
  const match = track.match(new RegExp(`${direction} (\\d+)`));
  return match ? parseInt(match[1], 10) : 0;
}

/** Combines `--name-status -z` and `--numstat -z` output of the same diff. */
export function parseChangedFiles(nameStatus: string, numstat: string): { files: ChangedFile[]; stats: DiffStats } {
  const counts = parseNumstat(numstat);
  const files: ChangedFile[] = [];
  const fields = nameStatus.split('\0');
  for (let i = 0; i + 1 < fields.length; ) {
    const status = fields[i++].charAt(0) as FileStatus;
    const oldPath = status === 'R' || status === 'C' ? fields[i++] : undefined;
    const path = fields[i++];
    if (!status || !path) continue;
    const { insertions, deletions } = counts.get(path) ?? { insertions: 0, deletions: 0 };
    files.push({ path, oldPath, status, insertions, deletions });
  }

  const stats: DiffStats = { files: files.length, insertions: 0, deletions: 0 };
  for (const file of files) {
    stats.insertions += file.insertions;
    stats.deletions += file.deletions;
  }
  return { files, stats };
}

function parseNumstat(output: string): Map<string, { insertions: number; deletions: number }> {
  const counts = new Map<string, { insertions: number; deletions: number }>();
  const fields = output.split('\0');
  for (let i = 0; i < fields.length; i++) {
    // "<ins>\t<del>\t<path>", or an empty path followed by the old and new paths for renames.
    const match = fields[i].match(/^(\d+|-)\t(\d+|-)\t([\s\S]*)$/);
    if (!match) continue;
    let path = match[3];
    if (!path) {
      path = fields[i + 2] ?? '';
      i += 2;
    }
    // Binary files report "-".
    counts.set(path, { insertions: Number(match[1]) || 0, deletions: Number(match[2]) || 0 });
  }
  return counts;
}

const CONFLICT_CODES = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);

/** Counts entries in `git status --porcelain -z` output. */
export function parseStatus(output: string): { changes: number; staged: number; conflicts: number } {
  let changes = 0;
  let staged = 0;
  let conflicts = 0;
  const fields = output.split('\0');
  for (let i = 0; i < fields.length; i++) {
    if (!fields[i]) continue;
    const code = fields[i].slice(0, 2);
    changes++;
    if (CONFLICT_CODES.has(code)) conflicts++;
    else if (!/[ ?!]/.test(code[0])) staged++;
    // Renames and copies are followed by the original path.
    if (/[RC]/.test(code)) i++;
  }
  return { changes, staged, conflicts };
}

/** Reads `git ls-files --unmerged -z`: one entry per version (1 base, 2 ours, 3 theirs) of each conflicted file. */
export function parseUnmerged(output: string): ConflictFile[] {
  const stages = new Map<string, Set<string>>();
  for (const entry of output.split('\0')) {
    const match = entry.match(/^\d+ \w+ (\d)\t([^]+)$/);
    if (!match) continue;
    const [, stage, path] = match;
    stages.set(path, (stages.get(path) ?? new Set()).add(stage));
  }
  return [...stages].map(([path, found]) => ({ path, oursDeleted: !found.has('2'), theirsDeleted: !found.has('3') }));
}
