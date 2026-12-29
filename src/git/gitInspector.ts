import type { ReflogEntry } from '../shared/messages';
import { UNCOMMITTED } from '../shared/messages';
import { parseBlame, type BlameLine } from './blame';
import { GitReader } from './gitReader';
import { parseReflog, REFLOG_FORMAT } from './parser';
import { runGitRaw } from './run';

const MAX_REFLOG = 500;

const DIFF_OPTIONS = ['--no-color', '--no-ext-diff', '-M'];

/** Reads what is needed to find out when and why something changed. */
export class GitInspector extends GitReader {
  /** The commit a hash, branch, tag or expression such as `HEAD~3` stands for. */
  async resolveCommit(text: string): Promise<string | undefined> {
    if (!text || text.startsWith('-')) return undefined;
    return (await this.exec(['rev-parse', '--verify', '--quiet', `${text}^{commit}`]).catch(() => '')).trim() || undefined;
  }

  /** Those of the given commits that neither a branch, a tag nor HEAD includes. */
  async findLost(hashes: string[]): Promise<Set<string>> {
    if (hashes.length === 0) return new Set();
    const refs = await this.exec(['for-each-ref', '--format=^%(objectname)', 'refs/heads', 'refs/remotes', 'refs/tags']);
    const head = await this.getHead();
    const out = await this.exec(['rev-list', '--stdin'], { input: `${[...hashes, head && `^${head}`].filter(Boolean).join('\n')}\n${refs}` });
    const unreachable = new Set(out.split('\n'));
    return new Set(hashes.filter((hash) => unreachable.has(hash)));
  }

  /** Earlier positions of `HEAD` or of a branch given by its full name, newest first. */
  async getReflog(ref: string): Promise<ReflogEntry[]> {
    const args = ['reflog', 'show', '-z', '--no-show-signature', '--date=iso-strict', `--max-count=${MAX_REFLOG}`, `--format=${REFLOG_FORMAT}`, ref, '--'];
    const entries = parseReflog(await this.exec(args).catch(() => ''), ref.replace(/^refs\/(heads|remotes)\//, ''));
    const lost = await this.findLost([...new Set(entries.map((e) => e.hash))]);
    return entries.map((e) => ({ ...e, isLost: lost.has(e.hash) }));
  }

  /** All files of a commit. */
  async getFiles(hash: string): Promise<{ paths: string[]; submodules: string[] }> {
    const paths: string[] = [];
    const submodules: string[] = [];
    for (const entry of (await this.exec(['ls-tree', '-r', '-z', '--full-tree', hash])).split('\0')) {
      if (!entry) continue;
      const file = entry.slice(entry.indexOf('\t') + 1);
      (entry.startsWith('160000 ') ? submodules : paths).push(file);
    }
    return { paths, submodules };
  }

  /** All changes of a commit with its message, or all differences between two commits, as text. */
  getPatchText(from: string | undefined, to: string): Promise<Buffer> {
    const args =
      to === UNCOMMITTED
        ? ['diff', ...DIFF_OPTIONS, from ?? 'HEAD', '--']
        : from
          ? ['diff', ...DIFF_OPTIONS, from, to, '--']
          : ['show', ...DIFF_OPTIONS, '--no-show-signature', '--format=fuller', '--stat', '--patch', '-m', '--first-parent', to, '--'];
    return runGitRaw(args, { cwd: this.root });
  }

  /** Says for each line which commit it comes from. `content` replaces the file on disk. */
  async blame(filePath: string, options: { ref?: string; content?: string; signal?: AbortSignal } = {}): Promise<BlameLine[]> {
    const { ref, content, signal } = options;
    const args = ['blame', '--incremental', ...(content !== undefined ? ['--contents', '-'] : []), ...(ref ? [ref] : []), '--', filePath];
    return parseBlame(await this.exec(args, { input: content, signal }));
  }
}
