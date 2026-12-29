import type { CommitOptions, GitRef, ResetMode } from '../shared/messages';
import { safeName } from './run';

// Arguments of the commands that have options. Dialogs show the same arguments
// as a preview, so what is shown is exactly what runs.

export interface MergeOptions {
  mode?: 'default' | 'no-ff' | 'ff-only' | 'squash';
  noCommit?: boolean;
  message?: string;
}

export function mergeArgs(ref: string, { mode = 'default', noCommit, message }: MergeOptions = {}): string[] {
  const makesCommit = mode === 'default' || mode === 'no-ff';
  const args = ['merge'];
  if (mode === 'squash' || mode === 'ff-only') args.push(`--${mode}`);
  // Without --no-ff, git ignores --no-commit when it can fast-forward.
  else if (mode === 'no-ff' || noCommit) args.push('--no-ff');
  if (makesCommit && noCommit) args.push('--no-commit');
  if (makesCommit && message) args.push('-m', message);
  else if (makesCommit) args.push('--no-edit');
  return [...args, safeName(ref)];
}

export interface PickOptions {
  /** For merges: the parent, counted from 1, whose side is kept. */
  mainline?: number;
  noCommit?: boolean;
  /** Mentions the original commit in the message. */
  recordOrigin?: boolean;
}

const pickOptions = ({ mainline, noCommit }: PickOptions) => [
  ...(mainline ? ['-m', String(mainline)] : []),
  ...(noCommit ? ['--no-commit'] : []),
];

export function cherryPickArgs(hashes: string[], options: PickOptions = {}): string[] {
  return ['cherry-pick', ...pickOptions(options), ...(options.recordOrigin ? ['-x'] : []), ...hashes];
}

export function revertArgs(hashes: string[], options: PickOptions = {}): string[] {
  return ['revert', '--no-edit', ...pickOptions(options), ...hashes];
}

export interface PlainRebaseOptions {
  /** Checks out this branch first. */
  branch?: string;
  autostash?: boolean;
  moveBranches?: boolean;
}

export function rebaseArgs(ref: string, { branch, autostash, moveBranches }: PlainRebaseOptions = {}): string[] {
  return [
    'rebase',
    ...(autostash ? ['--autostash'] : []),
    ...(moveBranches ? ['--update-refs'] : []),
    safeName(ref),
    ...(branch ? [safeName(branch)] : []),
  ];
}

export interface PushTarget {
  remote: string;
  branch: string;
  /** Name on the remote when it differs. */
  remoteBranch?: string;
  force?: boolean;
  setUpstream?: boolean;
  tags?: boolean;
}

export function pushArgs(target: PushTarget): string[] {
  const { remote, branch, remoteBranch = branch } = target;
  return [
    'push',
    // Refuses to overwrite commits that were not fetched yet.
    ...(target.force ? ['--force-with-lease'] : []),
    ...(target.setUpstream ? ['--set-upstream'] : []),
    ...(target.tags ? ['--tags'] : []),
    safeName(remote),
    `refs/heads/${branch}:refs/heads/${remoteBranch}`,
  ];
}

export interface PullOptions {
  /** Pulls the upstream branch when not given. */
  from?: Pick<GitRef, 'name' | 'remote'>;
  mode?: 'default' | 'merge' | 'rebase' | 'ff-only';
}

export function pullArgs({ from, mode = 'default' }: PullOptions = {}): string[] {
  const how = { default: ['--no-edit'], merge: ['--no-rebase', '--no-edit'], rebase: ['--rebase'], 'ff-only': ['--ff-only'] }[mode];
  return ['pull', ...how, ...(from ? [safeName(from.remote ?? ''), `refs/heads/${from.name}`] : [])];
}

export interface FetchOptions {
  /** Fetches from all remotes when not given. */
  remote?: string;
  prune?: boolean;
  pruneTags?: boolean;
  tags?: boolean;
}

export function fetchArgs({ remote, prune, pruneTags, tags }: FetchOptions = {}): string[] {
  return [
    'fetch',
    // --prune-tags has no effect, or is refused, without --prune.
    ...(prune || pruneTags ? ['--prune'] : []),
    ...(pruneTags ? ['--prune-tags'] : []),
    ...(tags ? ['--tags'] : []),
    remote ? safeName(remote) : '--all',
  ];
}

export interface StashOptions {
  message?: string;
  includeUntracked?: boolean;
  keepStaged?: boolean;
}

export function stashArgs({ message, includeUntracked, keepStaged }: StashOptions): string[] {
  return [
    'stash',
    'push',
    ...(includeUntracked ? ['--include-untracked'] : []),
    ...(keepStaged ? ['--keep-index'] : []),
    ...(message ? ['-m', message] : []),
  ];
}

/** An annotated tag when a message is given, a lightweight one otherwise. */
export function tagArgs(name: string, hash: string, message?: string): string[] {
  return ['tag', ...(message ? ['-a', '-m', message] : []), safeName(name), hash];
}

export function branchArgs(name: string, hash: string, checkout: boolean): string[] {
  return checkout ? ['checkout', '-b', safeName(name), hash, '--'] : ['branch', safeName(name), hash];
}

export function resetArgs(hash: string, mode: ResetMode): string[] {
  return ['reset', `--${mode}`, hash, '--'];
}

/** The message is passed through standard input. */
export function commitArgs({ amend, signOff, author, date }: CommitOptions): string[] {
  return [
    'commit',
    '-F',
    '-',
    ...(amend ? ['--amend'] : []),
    ...(signOff ? ['--signoff'] : []),
    ...(author ? [`--author=${author}`] : []),
    ...(date ? [`--date=${date}`] : []),
  ];
}

export interface ApplyOptions {
  /** Creates the commits described in the patches, instead of only changing files. */
  asCommits?: boolean;
  /** Merges what does not fit exactly, which can end in conflicts. */
  merge?: boolean;
  reverse?: boolean;
  /** For commits: the line endings in the patch are those of the files. */
  keepLineEndings?: boolean;
}

export function applyArgs(files: string[], { asCommits, merge, reverse, keepLineEndings }: ApplyOptions = {}): string[] {
  return asCommits
    ? ['am', '--3way', ...(keepLineEndings ? ['--keep-cr'] : []), '--', ...files]
    : ['apply', ...(merge ? ['--3way'] : []), ...(reverse ? ['--reverse'] : []), '--', ...files];
}

/** Writes a command the way it could be typed into a terminal. */
export function formatCommand(args: string[]): string {
  const quote = (arg: string) => (/^[\w./:=@~^+-]+$/.test(arg) ? arg : `"${arg.replace(/(["\\$`])/g, '\\$1')}"`);
  return ['git', ...args.map(quote)].join(' ');
}
