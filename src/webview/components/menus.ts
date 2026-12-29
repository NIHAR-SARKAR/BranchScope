import { UNCOMMITTED, type GitCommit, type GitRef } from '../../shared/messages';
import { clearSelection, compareCommits, getSelectedRows, isOnCurrentBranch, post, selectCommit, setHiddenRefs } from '../controller';
import { useGraphStore } from '../store/graphStore';
import type { MenuItem } from './ContextMenu';

export const refLabel = (ref: GitRef) => (ref.remote ? `${ref.remote}/${ref.name}` : ref.name);

const copy = (label: string, text: string): MenuItem => ({
  label,
  action: () => post({ type: 'copyText', payload: { text } }),
});

/** Menu of a row, which can be a commit, a stash or the uncommitted changes. */
export function rowMenu(row: GitCommit): MenuItem[] {
  const { selection } = useGraphStore.getState();
  if (selection.length > 1 && selection.includes(row.hash)) return selectionMenu();
  if (row.hash === UNCOMMITTED) return [...uncommittedMenu(), ...compareMenu(row)];
  if (row.stash) return [...stashMenu(row), ...compareMenu(row)];
  return commitMenu(row);
}

/** Actions on several selected commits. */
export function selectionMenu(): MenuItem[] {
  const rows = getSelectedRows();
  const commits = rows.filter((r) => r.hash !== UNCOMMITTED);
  const hashes = commits.map((r) => r.hash);
  const areCommits = commits.length === rows.length && !rows.some((r) => r.stash);
  const isOnBranch = isOnCurrentBranch(hashes);
  return [
    ...(areCommits
      ? [
          ...(isOnBranch ? [{ label: 'Combine into One…', action: () => post({ type: 'combineCommits', payload: { hashes } }) }] : []),
          ...(isOnBranch ? [] : [{ label: 'Cherry-Pick…', action: () => post({ type: 'cherryPick', payload: { hashes } }) }]),
          { label: 'Revert…', action: () => post({ type: 'revert', payload: { hashes } }) },
          'separator' as const,
        ]
      : []),
    { label: 'Compare Oldest with Newest', action: () => compareCommits(rows[rows.length - 1].hash, rows[0].hash) },
    copy('Copy Hashes', hashes.join('\n')),
    copy('Copy Messages', commits.map((r) => r.message).join('\n')),
    'separator',
    { label: 'Clear Selection', action: clearSelection },
  ];
}

function uncommittedMenu(): MenuItem[] {
  return [
    { label: 'Commit…', action: () => selectCommit(UNCOMMITTED) },
    { label: 'Open Source Control', action: () => post({ type: 'openSourceControl' }) },
    { label: 'Stash Changes…', action: () => post({ type: 'stashChanges' }) },
    'separator',
    { label: 'Discard All Changes…', danger: true, action: () => post({ type: 'discardChanges' }) },
    { label: 'Delete Untracked Files…', danger: true, action: () => post({ type: 'cleanUntracked' }) },
  ];
}

function stashMenu(row: GitCommit): MenuItem[] {
  const payload = { stash: row.stash! };
  return [
    { label: 'Apply Stash', action: () => post({ type: 'stashApply', payload }) },
    { label: 'Pop Stash', action: () => post({ type: 'stashPop', payload }) },
    { label: 'Create Branch from Stash…', action: () => post({ type: 'stashBranch', payload }) },
    'separator',
    copy('Copy Stash Name', row.stash!.name),
    copy('Copy Stash Hash', row.hash),
    'separator',
    { label: 'Drop Stash…', danger: true, action: () => post({ type: 'stashDrop', payload }) },
  ];
}

function compareMenu(row: GitCommit): MenuItem[] {
  const { selectedHash } = useGraphStore.getState();
  if (!selectedHash || selectedHash === row.hash) return [];
  return ['separator', { label: 'Compare with Selected', action: () => compareCommits(selectedHash, row.hash) }];
}

function commitMenu({ hash, parents }: GitCommit): MenuItem[] {
  const payload = { hash };
  const status = useGraphStore.getState().repoState?.status;
  const hasChanges = (status?.changes ?? 0) > 0;
  const isOnBranch = isOnCurrentBranch([hash]);
  // Merges cannot be rebased, but the message of the newest commit can always be changed.
  const isEditable = isOnBranch && parents.length < 2;
  return [
    { label: 'Checkout…', action: () => post({ type: 'checkoutCommit', payload }) },
    { label: 'Create Branch…', action: () => post({ type: 'createBranch', payload }) },
    { label: 'Add Tag…', action: () => post({ type: 'addTag', payload }) },
    'separator',
    ...(isOnBranch
      ? []
      : [
          { label: 'Merge into Current Branch…', action: () => post({ type: 'mergeCommit', payload }) },
          { label: 'Cherry-Pick…', action: () => post({ type: 'cherryPick', payload: { hashes: [hash] } }) },
        ]),
    { label: 'Revert…', action: () => post({ type: 'revert', payload: { hashes: [hash] } }) },
    'separator',
    ...(isEditable || hash === status?.head ? [{ label: 'Reword…', action: () => post({ type: 'reword', payload }) }] : []),
    ...(isOnBranch && status?.staged ? [{ label: 'Add Staged Changes to This Commit', action: () => post({ type: 'fixup', payload }) }] : []),
    ...(isEditable ? [{ label: 'Interactive Rebase from Here…', action: () => post({ type: 'planRebase', payload }) }] : []),
    { label: 'Reset Current Branch to Here…', danger: true, action: () => post({ type: 'reset', payload }) },
    ...(isEditable ? [{ label: 'Drop Commit…', danger: true, action: () => post({ type: 'dropCommit', payload }) }] : []),
    ...compareMenu({ hash } as GitCommit),
    ...(parents[0] || hasChanges ? (['separator'] as MenuItem[]) : []),
    ...(parents[0] ? [{ label: 'Compare with Previous', action: () => compareCommits(parents[0], hash) }] : []),
    ...(hasChanges ? [{ label: 'Compare with Working Tree', action: () => compareCommits(hash, UNCOMMITTED) }] : []),
    'separator',
    copy('Copy Hash', hash),
    { label: 'View on Remote', action: () => post({ type: 'openRemote', payload }) },
  ];
}

export function refMenu(ref: GitRef): MenuItem[] {
  const { name } = ref;
  if (ref.type === 'tag') {
    return [
      { label: 'View Tag Details', action: () => post({ type: 'showTag', payload: { name } }) },
      { label: 'Push Tag', action: () => post({ type: 'pushTag', payload: { name } }) },
      copy('Copy Tag Name', name),
      'separator',
      { label: 'Delete Tag…', danger: true, action: () => post({ type: 'deleteTag', payload: { name } }) },
    ];
  }

  const { repoState, hiddenRefs } = useGraphStore.getState();
  const branches = repoState?.branches ?? [];
  const isCurrent = ref.type === 'head' && name === repoState?.status.branch;
  const items: MenuItem[] = [];

  if (!isCurrent) {
    items.push(
      { label: 'Checkout', action: () => post({ type: 'checkoutBranch', payload: { ref } }) },
      { label: 'Merge into Current Branch…', action: () => post({ type: 'mergeBranch', payload: { ref } }) },
      { label: 'Rebase Current Branch onto This…', action: () => post({ type: 'rebaseOnto', payload: { ref } }) }
    );
  }
  if (ref.type === 'remote') {
    items.push({ label: 'Pull into Current Branch…', action: () => post({ type: 'pullBranch', payload: { ref } }) });
    if (branches.some((b) => b.type === 'head' && b.name === name && !b.current)) {
      items.push({ label: 'Fetch into Local Branch…', action: () => post({ type: 'fetchIntoLocal', payload: { ref } }) });
    }
  } else if (repoState?.remotes.length) {
    if (items.length) items.push('separator');
    items.push(
      { label: 'Push…', action: () => post({ type: 'pushBranch', payload: { name } }) },
      { label: 'Create Pull Request', action: () => post({ type: 'createPullRequest', payload: { name } }) }
    );
  }

  const isHidden = hiddenRefs.has(ref.fullName);
  items.push(
    'separator',
    {
      label: 'Show Only This Branch',
      action: () => setHiddenRefs(new Set(branches.map((b) => b.fullName).filter((n) => n !== ref.fullName))),
    },
    {
      label: isHidden ? 'Show in Graph' : 'Hide in Graph',
      action: () => {
        const next = new Set(hiddenRefs);
        if (!next.delete(ref.fullName)) next.add(ref.fullName);
        setHiddenRefs(next);
      },
    },
    copy('Copy Branch Name', refLabel(ref)),
    'separator'
  );
  if (ref.type === 'head') {
    items.push({ label: 'Rename…', action: () => post({ type: 'renameBranch', payload: { name } }) });
    if (!isCurrent) {
      items.push({ label: 'Delete…', danger: true, action: () => post({ type: 'deleteBranch', payload: { name } }) });
    }
  } else {
    items.push({ label: 'Delete on Remote…', danger: true, action: () => post({ type: 'deleteRemoteBranch', payload: { ref } }) });
  }
  return items;
}
