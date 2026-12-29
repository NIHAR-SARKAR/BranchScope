import type { RebaseCommit, RebaseStep } from './messages';

/** A commit that stays, together with the ones that are joined with it. */
export interface RebaseGroup {
  leader: RebaseStep;
  followers: RebaseStep[];
}

/** Groups steps, given oldest first. Dropped commits belong to no group. */
export function groupSteps(steps: RebaseStep[]): RebaseGroup[] {
  const groups: RebaseGroup[] = [];
  for (const step of steps) {
    if (step.action === 'drop') continue;
    const last = groups[groups.length - 1];
    if ((step.action === 'squash' || step.action === 'fixup') && last) last.followers.push(step);
    else groups.push({ leader: step, followers: [] });
  }
  return groups;
}

/** `hasBase` tells whether something is left when every commit is dropped. */
export function stepsError(steps: RebaseStep[], hasBase: boolean): string | undefined {
  const groups = groupSteps(steps);
  const [first] = groups;
  if (!first) return hasBase ? undefined : 'Keep at least one commit.';
  if (first.leader.action === 'squash' || first.leader.action === 'fixup') return 'The first commit has no earlier one to be joined with.';
  if (groups.some((g) => hasOwnMessage(g) && g.leader.message?.trim() === '')) return 'Enter a message for every commit you change.';
  return undefined;
}

/** Whether the message of this group's commit is written by the user. */
export function hasOwnMessage({ leader, followers }: RebaseGroup): boolean {
  return leader.action === 'reword' || followers.some((f) => f.action === 'squash');
}

/** The messages of a commit and of those squashed into it. Fixups leave theirs out. */
export function joinMessages({ leader, followers }: RebaseGroup, commits: Map<string, Pick<RebaseCommit, 'message'>>): string {
  return [leader, ...followers.filter((f) => f.action === 'squash')].map((s) => commits.get(s.hash)?.message ?? '').filter(Boolean).join('\n\n');
}
