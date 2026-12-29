import type { BlameCommit, BlameLine } from './git/blame';

const NAME_WIDTH = 16;
const AGE_WIDTH = 9;
/** Spaces would be joined into one. */
const NBSP = '\u00a0';

export const NOTE_WIDTH = NAME_WIDTH + AGE_WIDTH + 3;

const UNITS: [name: string, seconds: number][] = [
  ['yr', 365 * 86400],
  ['mo', 30 * 86400],
  ['wk', 7 * 86400],
  ['day', 86400],
  ['hr', 3600],
  ['min', 60],
];

export function formatAge(time: number, now: number): string {
  for (const [name, seconds] of UNITS) {
    const count = Math.floor((now - time) / seconds);
    if (count >= 1) return `${count} ${name}${count > 1 && name !== 'min' && name !== 'mo' ? 's' : ''}`;
  }
  return 'now';
}

/** The text beside the first line of a group, always equally wide. */
export function formatNote(commit: BlameCommit, now: number): string {
  const name = commit.isUncommitted ? 'Not committed' : commit.author;
  const characters = [...name];
  const short = characters.length > NAME_WIDTH ? `${characters.slice(0, NAME_WIDTH - 1).join('')}…` : name;
  const age = commit.isUncommitted ? '' : formatAge(commit.time, now);
  return `${short.padEnd(NAME_WIDTH)} ${age.padStart(AGE_WIDTH)}`.replace(/ /g, NBSP);
}

/** From 0 for the oldest commit in a file to 1 for the newest. Compares ranks, so that one old commit does not make all others look alike. */
export function rankByAge(lines: BlameLine[]): Map<BlameCommit, number> {
  const commits = [...new Set(lines.filter(Boolean).map((l) => l.commit))].filter((c) => !c.isUncommitted).sort((a, b) => a.time - b.time);
  return new Map(commits.map((c, i) => [c, commits.length > 1 ? i / (commits.length - 1) : 1]));
}
