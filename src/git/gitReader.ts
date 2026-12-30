import * as fs from 'fs';
import * as path from 'path';
import { UNCOMMITTED } from '../shared/messages';
import type {
  ChangedFile,
  CommitOrder,
  DiffStats,
  GitCommit,
  GitCommitDetail,
  GitOperation,
  GitRef,
  GitStash,
  LogFilter,
  LogQuery,
  RepoState,
  RepoStatus,
  TagDetail,
} from '../shared/messages';
import { createMatcher } from '../shared/search';
import {
  DETAIL_FORMAT,
  REF_FORMAT,
  STASH_FORMAT,
  TAG_FORMAT,
  logFormat,
  parseChangedFiles,
  parseCommitHeader,
  parseGitLog,
  parseRefs,
  parseStashes,
  parseStatus,
  parseTag,
  type ParsedRefs,
} from './parser';
import { toWebUrl } from './remoteUrl';
import { readBisect } from './bisect';
import { runGit, runGitRaw, safeName, type RunOptions } from './run';

export interface LogOptions {
  order: CommitOrder;
  firstParent: boolean;
  useMailmap: boolean;
  showTags: boolean;
  /** Also show commits that only the reflog still knows. */
  includeReflogs: boolean;
}

export const defaultLogOptions: LogOptions = {
  order: 'topo',
  firstParent: false,
  useMailmap: true,
  showTags: true,
  includeReflogs: false,
};

/** Finds changes on every branch, but not the merges that only pass them on. */
const ALL_CHANGES = ['--full-history', '--no-merges'];

const REF_PATTERNS = ['refs/heads', 'refs/remotes', 'refs/tags'];

/** Commits examined in one go when searching. Looking at changed lines takes far longer than reading messages. */
const SEARCH_COMMITS = 5000;
const CODE_SEARCH_COMMITS = 300;
/** A search answers after this time with what it has found so far. */
const SEARCH_TIME_MS = 700;

export interface LogPage {
  commits: GitCommit[];
  hasMore: boolean;
  /** Offset of the next page. */
  next: number;
}

export interface RecentHistory {
  commits: GitCommit[];
  /** Commits of the upstream branch that are not in this one. */
  incoming: GitCommit[];
  /** Those of the commits that are not in the upstream branch. */
  unpushed: Set<string>;
  upstream?: string;
  ahead: number;
  behind: number;
}

interface LogSource {
  global: string[];
  args: string[];
  input?: string;
}

/** Matches files whose path contains the text, wherever they are. */
function pathPattern(text: string): string {
  return `:(top,icase)*${text.replace(/\\/g, '/').replace(/[*?[\]]/g, '\\$&')}*`;
}

/** Conditions git checks itself. */
function filterArgs({ author, since, until, noMerges }: LogFilter = {}): string[] {
  return [
    ...(author?.trim() ? ['--fixed-strings', '--regexp-ignore-case', `--author=${author.trim()}`] : []),
    // Without a time, git would use the current one.
    ...(since ? [`--since=${since}T00:00:00`] : []),
    ...(until ? [`--until=${until}T23:59:59`] : []),
    ...(noMerges ? ['--no-merges'] : []),
  ];
}

function withoutTags(byCommit: Map<string, GitRef[]>): Map<string, GitRef[]> {
  return new Map([...byCommit].map(([hash, refs]) => [hash, refs.filter((r) => r.type !== 'tag')]));
}

/** Everything that only reads the repository. */
export class GitReader {
  private gitDir?: Promise<string>;
  private pageStart?: { refs: ParsedRefs; head: string | undefined };

  constructor(readonly root: string) {}

  static async isGitInstalled(): Promise<boolean> {
    try {
      await runGit(['--version']);
      return true;
    } catch {
      return false;
    }
  }

  static async findRepoRoot(cwd: string): Promise<string> {
    const out = await runGit(['rev-parse', '--show-toplevel'], { cwd });
    return path.normalize(out.replace(/\r?\n$/, ''));
  }

  exec(args: string[], options: Omit<RunOptions, 'cwd'> = {}): Promise<string> {
    return runGit(args, { ...options, cwd: this.root });
  }

  // ---- Reading ----

  getGitDir(): Promise<string> {
    this.gitDir ??= this.exec(['rev-parse', '--absolute-git-dir']).then((out) => path.normalize(out.trim()));
    return this.gitDir;
  }

  /** Directory shared by all worktrees, where branches and tags live. */
  async getCommonDir(): Promise<string> {
    const out = await this.exec(['rev-parse', '--git-common-dir']);
    return path.resolve(this.root, out.trim());
  }

  async getRemotes(): Promise<string[]> {
    return (await this.exec(['remote'])).split('\n').filter(Boolean);
  }

  /** Address of the given remote, or of the main one when passed a list or nothing. */
  async getRemoteUrl(from?: string[] | string): Promise<string | undefined> {
    const remotes = typeof from === 'string' ? [from] : (from ?? (await this.getRemotes()));
    const remote = remotes.includes('origin') ? 'origin' : remotes[0];
    if (!remote) return undefined;
    return (await this.exec(['remote', 'get-url', remote])).trim() || undefined;
  }

  async getRefs(remotes?: string[]): Promise<ParsedRefs> {
    const [out, names] = await Promise.all([
      this.exec(['for-each-ref', `--format=${REF_FORMAT}`, ...REF_PATTERNS]),
      remotes ?? this.getRemotes(),
    ]);
    return parseRefs(out, names);
  }

  /** Changes whenever a ref or HEAD moves; used to skip needless reloads. */
  async getRefsSignature(): Promise<string> {
    const [refs, head, branch] = await Promise.all([
      this.exec(['for-each-ref', '--format=%(refname) %(objectname)']),
      this.getHead(),
      this.getCurrentBranch(),
    ]);
    return `${head}\n${branch}\n${refs}`;
  }

  async getHead(): Promise<string | undefined> {
    try {
      return (await this.exec(['rev-parse', '--verify', '--quiet', 'HEAD'])).trim();
    } catch {
      return undefined;
    }
  }

  async getCurrentBranch(): Promise<string | undefined> {
    try {
      return (await this.exec(['symbolic-ref', '--quiet', '--short', 'HEAD'])).trim();
    } catch {
      return undefined;
    }
  }

  async getStatus(): Promise<RepoStatus> {
    const [head, branch, status, operation, bisect] = await Promise.all([
      this.getHead(),
      this.getCurrentBranch(),
      this.exec(['status', '--porcelain', '-z']),
      this.getOperation(),
      readBisect(this),
    ]);
    const rebase = operation === 'rebase' ? await this.getRebaseProgress() : undefined;
    return { head, branch, operation, rebase, bisect, ...parseStatus(status) };
  }

  private async getRebaseProgress(): Promise<RepoStatus['rebase']> {
    const folder = path.join(await this.getGitDir(), 'rebase-merge');
    const read = async (name: string) => Number(await fs.promises.readFile(path.join(folder, name), 'utf8').catch(() => 0));
    const [step, total] = await Promise.all([read('msgnum'), read('end')]);
    return total ? { step, total, isEditing: fs.existsSync(path.join(folder, 'amend')) } : undefined;
  }

  async getOperation(): Promise<GitOperation | undefined> {
    const gitDir = await this.getGitDir();
    const has = (name: string) => fs.existsSync(path.join(gitDir, name));
    if (has('rebase-apply/applying')) return 'am';
    // A rebase also writes CHERRY_PICK_HEAD when it stops, so check it first.
    if (has('rebase-merge') || has('rebase-apply')) return 'rebase';
    if (has('MERGE_HEAD')) return 'merge';
    if (has('CHERRY_PICK_HEAD')) return 'cherry-pick';
    if (has('REVERT_HEAD')) return 'revert';
    // Between two commits of a longer cherry-pick or revert, only its list of steps is left.
    const [next] = (await fs.promises.readFile(path.join(gitDir, 'sequencer/todo'), 'utf8').catch(() => '')).split(' ');
    return next === 'pick' ? 'cherry-pick' : next === 'revert' ? 'revert' : undefined;
  }

  async getRepoState(): Promise<RepoState> {
    const remotes = await this.getRemotes();
    const [refs, stashes, status] = await Promise.all([this.getRefs(remotes), this.getStashes(), this.getStatus()]);
    const remoteUrl = await this.getRemoteUrl(remotes);
    const webUrl = remoteUrl && toWebUrl(remoteUrl);
    return { root: this.root, branches: refs.branches, remotes, webUrl, stashes, status };
  }

  /** The newest commits of the checked-out branch, compared with its upstream branch. */
  async getRecent(limit: number): Promise<RecentHistory> {
    const none: RecentHistory = { commits: [], incoming: [], unpushed: new Set(), ahead: 0, behind: 0 };
    if (!(await this.getHead())) return none;
    const read = async (range: string) => {
      const args = ['log', '-z', '--no-color', '--no-show-signature', `--max-count=${limit}`, `--format=${logFormat(true)}`, range, '--'];
      return parseGitLog(await this.exec(args), new Map());
    };
    // Fails without an upstream branch, or when that was deleted.
    const upstream = await this.exec(['rev-parse', '--abbrev-ref', '--symbolic-full-name', '@{upstream}']).then((out) => out.trim(), () => undefined);
    if (!upstream) return { ...none, commits: await read('HEAD') };
    const [commits, incoming, unpushed, counts] = await Promise.all([
      read('HEAD'),
      read('HEAD..@{upstream}'),
      this.exec(['rev-list', `--max-count=${limit}`, '@{upstream}..HEAD', '--']),
      this.exec(['rev-list', '--left-right', '--count', 'HEAD...@{upstream}', '--']),
    ]);
    const [ahead, behind] = counts.trim().split(/\s+/).map(Number);
    return { commits, incoming, unpushed: new Set(unpushed.split('\n').filter(Boolean)), upstream, ahead, behind };
  }

  /** Local branches, the most recently committed first. */
  async getBranchOverview(limit: number): Promise<{ name: string; hash: string; date: string; current: boolean; merged: boolean; ahead: number; behind: number }[]> {
    const format = ['%(refname:short)', '%(objectname)', '%(committerdate:iso-strict)', '%(HEAD)', '%(upstream:track)'].join('%00');
    const [all, merged] = await Promise.all([
      this.exec(['for-each-ref', '--sort=-committerdate', `--count=${limit}`, `--format=${format}`, 'refs/heads']),
      // Fails before the first commit.
      this.exec(['for-each-ref', '--merged=HEAD', '--format=%(refname:short)', 'refs/heads']).catch(() => ''),
    ]);
    const isMerged = new Set(merged.split('\n').filter(Boolean));
    return all.split('\n').filter(Boolean).map((line) => {
      const [name, hash, date, head, track = ''] = line.split('\0');
      const count = (word: string) => Number(track.match(new RegExp(`${word} (\\d+)`))?.[1] ?? 0);
      return { name, hash, date, current: head === '*', merged: isMerged.has(name), ahead: count('ahead'), behind: count('behind') };
    });
  }

  /**
   * Compares HEAD with the main branch, or with the upstream branch when the main one is checked out.
   * Returns undefined when there is nothing to compare with.
   */
  async getBranchMap(branch: string | undefined, upstream: string | undefined): Promise<{ base: string; isUpstream: boolean; ahead: number; behind: number } | undefined> {
    const exists = (ref: string) => this.exec(['rev-parse', '--verify', '--quiet', ref]).then(() => true, () => false);
    // What the remote calls its main branch, then the usual names.
    const remoteHead = await this.exec(['symbolic-ref', '--quiet', 'refs/remotes/origin/HEAD']).then((out) => out.trim().replace('refs/remotes/origin/', ''), () => '');
    let main: string | undefined;
    for (const name of [remoteHead, 'main', 'master']) {
      if (name && (await exists(`refs/heads/${name}`))) {
        main = name;
        break;
      }
    }
    const isUpstream = !main || main === branch;
    const base = isUpstream ? upstream : main;
    if (!base) return undefined;
    const counts = await this.exec(['rev-list', '--left-right', '--count', `HEAD...${isUpstream ? base : `refs/heads/${base}`}`, '--']);
    const [ahead, behind] = counts.trim().split(/\s+/).map(Number);
    return { base, isUpstream, ahead, behind };
  }

  /** When the commits of the last days on the checked-out branch were made. */
  async getCommitDates(days: number): Promise<string[]> {
    const out = await this.exec(['log', '--no-show-signature', `--since=${days}.days`, '--format=%cI', 'HEAD', '--']);
    return out.split('\n').filter(Boolean);
  }

  /**
   * Reads a page of the history. A filter that git does not offer is applied here, to one part of the
   * history after the other. Such a page ends early when it takes long, so that results appear as they are found.
   */
  async getLog(query: LogQuery, offset: number, limit: number, options: LogOptions = defaultLogOptions, signal?: AbortSignal): Promise<LogPage> {
    const { search, onlyLabelled } = query.filter ?? {};
    const matches = search && createMatcher(search.text, search.scope, search.isRegex);
    const code = search?.scope === 'code' && search.text.trim() ? search : undefined;
    // All pages belong to the state of the first one. Reading thousands of branches again would also take long.
    if (offset === 0 || !this.pageStart) {
      const [refs, head] = await Promise.all([this.getRefs(), this.getHead()]);
      this.pageStart = { refs, head };
    }
    const { refs, head } = this.pageStart;
    const labels = options.showTags ? refs.byCommit : withoutTags(refs.byCommit);
    const source = this.getSource(query, refs, head, options);
    if (!source) return { commits: [], hasMore: false, next: offset };

    const read = async (skip: number, count: number) => {
      const args = [
        ...source.global,
        'log',
        '-z',
        '--no-color',
        '--no-show-signature',
        `--${options.order}-order`,
        `--format=${logFormat(options.useMailmap, !!matches)}`,
        ...(options.firstParent ? ['--first-parent'] : []),
        ...filterArgs(query.filter),
        `--skip=${skip}`,
        // One extra commit tells whether there is another page.
        `--max-count=${count + 1}`,
        ...source.args,
      ];
      const commits = parseGitLog(await this.exec(args, { input: source.input, signal }), labels, !!matches);
      return { commits: commits.slice(0, count), hasMore: commits.length > count };
    };
    if (!matches && !code && !onlyLabelled) return { ...(await read(offset, limit)), next: offset + limit };

    const started = Date.now();
    const found: GitCommit[] = [];
    let next = offset;
    let hasMore = true;
    while (hasMore && found.length < limit && Date.now() - started < SEARCH_TIME_MS) {
      const size = code ? CODE_SEARCH_COMMITS : SEARCH_COMMITS;
      const part = await read(next, size);
      next += size;
      hasMore = part.hasMore;
      const changed = code && (await this.findChangedCode(part.commits.map((c) => c.hash), code, signal));
      for (const { body, ...commit } of part.commits) {
        if (onlyLabelled && commit.refs.length === 0) continue;
        if (changed && !changed.has(commit.hash)) continue;
        if (!matches || matches({ ...commit, body })) found.push(commit);
      }
    }
    return { commits: found, hasMore, next };
  }

  /** Those of the given commits that add or remove a line with this text. */
  private async findChangedCode(hashes: string[], search: { text: string; isRegex: boolean }, signal?: AbortSignal): Promise<Set<string>> {
    if (hashes.length === 0) return new Set();
    const pattern = search.isRegex ? search.text.trim() : search.text.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const out = await this.exec(['log', '--no-walk=unsorted', '--stdin', '--no-show-signature', '--no-ext-diff', '-s', '-i', `-G${pattern}`, '--format=%H'], {
      input: `${hashes.join('\n')}\n`,
      signal,
    });
    return new Set(out.split('\n').filter(Boolean));
  }

  /** The commits to start from, and the files to look at. */
  private getSource(query: LogQuery, refs: ParsedRefs, head: string | undefined, options: LogOptions): LogSource | undefined {
    const { from, to, search } = query.filter ?? {};
    const range = from || to ? [`${from ? `${safeName(from)}..` : ''}${safeName(to || 'HEAD')}`] : undefined;
    if (query.filePath) {
      if (!head) return undefined;
      // Git can follow renames of a single file only.
      const follow = query.filePath.endsWith('/') ? ALL_CHANGES : ['--follow'];
      return { global: ['--literal-pathspecs'], args: [...follow, ...(range ?? ['HEAD']), '--', query.filePath] };
    }
    const start = range ? { args: range, input: undefined } : this.selectRefs(query, refs, head, options);
    if (!start) return undefined;
    const paths = search?.scope === 'file' && search.text.trim() ? [pathPattern(search.text.trim())] : [];
    return { global: [], args: [...(paths.length ? ALL_CHANGES : []), ...start.args, '--', ...paths], input: start.input };
  }

  /** Hashes of the shown commits that touch a file whose path contains `text`. */
  async findCommitsByFile(text: string, query: LogQuery, options = defaultLogOptions): Promise<string[]> {
    const [refs, head] = await Promise.all([this.getRefs(), this.getHead()]);
    const selection = this.selectRefs(query, refs, head, options);
    if (!selection) return [];
    const out = await this.exec(['log', '--no-show-signature', '--format=%H', ...ALL_CHANGES, ...selection.args, '--', pathPattern(text)], {
      input: selection.input,
    });
    return out.split('\n').filter(Boolean);
  }

  /** Revision arguments for the visible branches, or undefined when nothing is visible. */
  private selectRefs(
    query: LogQuery,
    refs: ParsedRefs,
    head: string | undefined,
    options: LogOptions
  ): { args: string[]; input?: string } | undefined {
    if (query.hiddenRefs.length === 0) {
      if (!head && refs.byCommit.size === 0) return undefined;
      return {
        args: [
          '--branches',
          ...(options.showTags ? ['--tags'] : []),
          ...(query.showRemotes ? ['--remotes'] : []),
          ...(options.includeReflogs ? ['--reflog'] : []),
          ...(head ? ['HEAD'] : []),
        ],
      };
    }
    // Tags are left out here, otherwise they would keep hidden branches visible.
    const hidden = new Set(query.hiddenRefs);
    const visible = refs.branches
      .filter((b) => !hidden.has(b.fullName) && (query.showRemotes || b.type === 'head'))
      .map((b) => b.fullName);
    const detached = !refs.branches.some((b) => b.current);
    if (head && detached) visible.push('HEAD');
    if (visible.length === 0) return undefined;
    // Passed through stdin because a long list would exceed the command line limit.
    return { args: ['--stdin'], input: visible.join('\n') + '\n' };
  }

  async getCommitDetail(hash: string, isStash = false): Promise<GitCommitDetail> {
    const header = parseCommitHeader(
      await this.exec(['log', '-1', '-z', '--no-color', '--no-show-signature', `--format=${DETAIL_FORMAT}`, hash, '--'])
    );
    // Merges are compared with their first parent, i.e. what the merge brought in.
    const { files, stats } = await this.getChangedFiles(header.parents[0], header.hash);
    if (isStash && header.parents[2]) {
      // A stash keeps untracked files in a third parent.
      const untracked = await this.getChangedFiles(undefined, header.parents[2]);
      files.push(...untracked.files.map((f) => ({ ...f, revision: header.parents[2] })));
      stats.files += untracked.stats.files;
      stats.insertions += untracked.stats.insertions;
    }
    return { ...header, stats, changedFiles: files };
  }

  /**
   * Files changed between two commits. `to` can be the working tree; without
   * `from`, everything in `to` counts as added.
   */
  async getChangedFiles(from: string | undefined, to: string): Promise<{ files: ChangedFile[]; stats: DiffStats }> {
    if (to === UNCOMMITTED) return this.getWorkingTreeChanges(from);
    const run = (format: string) =>
      this.exec([
        'diff-tree',
        '-r',
        '-z',
        '-M',
        '--no-commit-id',
        '--no-ext-diff',
        format,
        ...(from ? [from, to] : ['--root', to]),
        '--',
      ]);
    const [nameStatus, numstat] = await Promise.all([run('--name-status'), run('--numstat')]);
    return parseChangedFiles(nameStatus, numstat);
  }

  private async getWorkingTreeChanges(from: string | undefined): Promise<{ files: ChangedFile[]; stats: DiffStats }> {
    const run = (format: string) =>
      this.exec(['diff', '-z', '-M', '--no-ext-diff', format, ...(from ? [from] : ['--cached']), '--']);
    const [nameStatus, numstat, untracked] = await Promise.all([
      run('--name-status'),
      run('--numstat'),
      this.exec(['ls-files', '-z', '--others', '--exclude-standard']),
    ]);
    const { files, stats } = parseChangedFiles(nameStatus, numstat);
    // Conflicted files are listed twice.
    const unique = [...new Map(files.map((f) => [f.path, f])).values()];
    for (const path of untracked.split('\0').filter(Boolean)) {
      unique.push({ path, status: 'U', insertions: 0, deletions: 0 });
    }
    return { files: unique, stats: { ...stats, files: unique.length } };
  }

  /** Branches and tags whose history includes a commit. */
  async getContaining(hash: string): Promise<{ refs: string[]; inHead: boolean }> {
    const [refs, inHead] = await Promise.all([
      this.exec(['for-each-ref', `--contains=${hash}`, '--format=%(refname:short)%00%(symref)', ...REF_PATTERNS]),
      this.isAncestorOfHead(hash),
    ]);
    const names = refs.split('\n').flatMap((line) => {
      const [name, symref] = line.split('\0');
      return name && !symref ? [name] : [];
    });
    return { refs: names, inHead };
  }

  async isAncestorOfHead(hash: string): Promise<boolean> {
    try {
      await this.exec(['merge-base', '--is-ancestor', hash, 'HEAD']);
      return true;
    } catch {
      return false;
    }
  }

  /** Short name of a branch, for messages git writes, or its full name when a tag has the same one. */
  async getShortName(ref: GitRef): Promise<string> {
    const name = ref.remote ? `${ref.remote}/${ref.name}` : ref.name;
    // Prints a warning and the wrong ref, or nothing, when the name is ambiguous.
    const found = await this.exec(['rev-parse', '--symbolic-full-name', '--verify', '--quiet', name]).catch(() => '');
    return found.trim() === ref.fullName ? name : ref.fullName;
  }

  async getTag(name: string): Promise<TagDetail | undefined> {
    return parseTag(name, await this.exec(['for-each-ref', `--format=${TAG_FORMAT}`, `refs/tags/${name}`]));
  }

  async getFileContent(ref: string, filePath: string): Promise<string> {
    return (await this.getFileBytes(ref, filePath)).toString('utf8');
  }

  /** Also works for files that are not text. An empty `ref` means the staging area. */
  getFileBytes(ref: string, filePath: string): Promise<Buffer> {
    return runGitRaw(['cat-file', 'blob', `${ref}:${filePath}`], { cwd: this.root });
  }

  async getStashes(): Promise<GitStash[]> {
    // An explicit --date would turn stash@{0} into stash@{<date>}, so rely on list order.
    return parseStashes(await this.exec(['stash', 'list', '-z', '--no-show-signature', `--format=${STASH_FORMAT}`]));
  }
}
