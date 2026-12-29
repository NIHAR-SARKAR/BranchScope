import * as fs from 'fs';
import * as path from 'path';
import type { BisectState } from '../shared/messages';
import type { GitReader } from './gitReader';

/** Listing more commits than this at the end would not help anyone. */
const MAX_SUSPECTS = 50;

/** Git can use other words than "good" and "bad", e.g. "old" and "new". */
export async function readBisectTerms(git: GitReader): Promise<{ bad: string; good: string }> {
  const terms = await fs.promises.readFile(path.join(await git.getGitDir(), 'BISECT_TERMS'), 'utf8').catch(() => '');
  const [bad = '', good = ''] = terms.split(/\r?\n/);
  return { bad: bad || 'bad', good: good || 'good' };
}

/** Works out how far a bisect has come, also one that was started in a terminal. */
export async function readBisect(git: GitReader): Promise<BisectState | undefined> {
  const gitDir = await git.getGitDir();
  if (!fs.existsSync(path.join(gitDir, 'BISECT_LOG'))) return undefined;
  const [terms, start, refs] = await Promise.all([
    readBisectTerms(git),
    fs.promises.readFile(path.join(gitDir, 'BISECT_START'), 'utf8').catch(() => ''),
    git.exec(['for-each-ref', '--format=%(refname) %(objectname)', 'refs/bisect']),
  ]);

  const state: BisectState = { good: [], skipped: [], start: start.trim() };
  for (const line of refs.split('\n')) {
    const [ref, hash] = line.split(' ');
    const name = ref.replace('refs/bisect/', '');
    if (name === terms.bad) state.bad = hash;
    else if (name.startsWith(`${terms.good}-`)) state.good.push(hash);
    else if (name.startsWith('skip-')) state.skipped.push(hash);
  }
  if (!state.bad || state.good.length === 0) return state;

  const range = [
    ...(fs.existsSync(path.join(gitDir, 'BISECT_FIRST_PARENT')) ? ['--first-parent'] : []),
    state.bad,
    '--not',
    ...state.good,
  ];
  const vars = await git.exec(['rev-list', '--bisect-vars', ...range]);
  const read = (name: string) => Number(vars.match(new RegExp(`^${name}=(\\d+)`, 'm'))?.[1] ?? 0);
  state.remaining = read('bisect_all');
  state.steps = read('bisect_steps');

  // At the end only the bad commit is left, possibly with some that could not be tested.
  if (state.remaining > Math.min(MAX_SUSPECTS, state.skipped.length + 1)) return state;
  const log = await git.exec(['log', '--no-show-signature', '--format=%H %s', ...range, '--']);
  const suspects = log
    .split('\n')
    .filter(Boolean)
    .map((line) => ({ hash: line.slice(0, line.indexOf(' ')), subject: line.slice(line.indexOf(' ') + 1) }));
  const skipped = new Set(state.skipped);
  if (suspects.every((s) => s.hash === state.bad || skipped.has(s.hash))) state.suspects = suspects;
  return state;
}
