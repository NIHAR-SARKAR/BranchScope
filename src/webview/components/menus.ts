import { UNCOMMITTED, type GitCommit, type GitRef } from '../../shared/messages';
import { clearSelection, compareCommits, expandRun, getSelectedRows, isOnCurrentBranch, openFiles, post, selectCommit, setHiddenRefs, showHistoryOf, showInGraph, updateFilter } from '../controller';
import { useGraphStore } from '../store/graphStore';
import type { MenuItem } from './ContextMenu';

export const refLabel = (ref: GitRef) => (ref.remote ? `${ref.remote}/${ref.name}` : ref.name);

const copy = (label: string, text: string): MenuItem => ({
  label,
  action: () => post({ type: 'copyText', payload: { text } }),
});

const separated = (items: MenuItem[]): MenuItem[] => (items.length ? ['separator', ...items] : []);

/** Menu of a row, which can be a commit, a stash or the uncommitted changes. */
export function rowMenu(row: GitCommit): MenuItem[] {
  const { selection } = useGraphStore.getState();
  if (row.run) return [{ label: 'Show These Commits', action: () => expandRun(row) }];
  if (selection.length > 1 && selection.includes(row.hash)) return selectionMenu();
  if (row.hash === UNCOMMITTED) return [...uncommittedMenu(), ...separated(compareMenu(row))];
  if (row.stash) return [...stashMenu(row), ...separated(compareMenu(row))];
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
          { label: 'Create Patch…', action: () => post({ type: 'createPatch', payload: { hashes } }) },
          ...(hashes.length === 2 && !useGraphStore.getState().repoState?.status.bisect
            ? [{ label: 'Find What Broke in Between (Bisect)…', action: () => post({ type: 'startBisect', payload: { good: hashes[1], bad: hashes[0] } }) }]
            : []),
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
    { label: 'Create Patch…', action: () => post({ type: 'createPatch', payload: { hashes: [] } }) },
    { label: 'View All Changes as Text', action: () => post({ type: 'openPatch', payload: { to: UNCOMMITTED } }) },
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
  return [{ label: 'Compare with Selected', action: () => compareCommits(selectedHash, row.hash) }];
}

function commitMenu({ hash, parents }: GitCommit): MenuItem[] {
  const payload = { hash };
  const { status, remotes } = useGraphStore.getState().repoState ?? {};
  const hasChanges = (status?.changes ?? 0) > 0;
  const isOnBranch = isOnCurrentBranch([hash]);
  // Merges cannot be rebased, but the message of the newest commit can always be changed.
  const isEditable = isOnBranch && parents.length < 2;
  const comparisons = [
    ...(parents[0] ? [{ label: 'Compare with Previous', action: () => compareCommits(parents[0], hash) }] : []),
    ...compareMenu({ hash } as GitCommit),
    ...(hasChanges ? [{ label: 'Compare with Working Tree', action: () => compareCommits(hash, UNCOMMITTED) }] : []),
  ];
  const edits: MenuItem[] = [
    ...(isEditable || hash === status?.head ? [{ label: 'Reword…', action: () => post({ type: 'reword', payload }) }] : []),
    ...(isOnBranch && status?.staged ? [{ label: 'Add Staged Changes to This Commit', action: () => post({ type: 'fixup', payload }) }] : []),
    ...(isEditable
      ? [
          { label: 'Interactive Rebase from Here…', action: () => post({ type: 'planRebase', payload }) },
          { label: 'Drop Commit…', danger: true, action: () => post({ type: 'dropCommit', payload }) },
        ]
      : []),
  ];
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
    { label: 'Reset Current Branch to Here…', danger: true, action: () => post({ type: 'reset', payload }) },
    ...(edits.length ? [{ label: 'Edit History', items: edits }] : []),
    'separator',
    ...(status?.bisect ? bisectMenu(hash, isOnBranch) : []),
    { label: 'Browse Files at This Commit', action: () => openFiles(hash) },
    ...(comparisons.length ? [{ label: 'Compare', items: comparisons }] : []),
    {
      label: 'More',
      items: [
        { label: 'View All Changes as Text', action: () => post({ type: 'openPatch', payload: { to: hash } }) },
        ...(parents.length < 2 ? [{ label: 'Create Patch…', action: () => post({ type: 'createPatch', payload: { hashes: [hash] } }) }] : []),
        ...(status?.bisect ? [] : bisectMenu(hash, isOnBranch)),
        ...(remotes?.length ? [{ label: 'View on Remote', action: () => post({ type: 'openRemote', payload }) }] : []),
      ],
    },
    'separator',
    ...(isInGraph(hash) ? [] : [{ label: 'Show in Graph', action: () => showInGraph(hash) }]),
    copy('Copy Hash', hash),
  ];
}

const isInGraph = (hash: string) => {
  const { rows, fileHistoryPath, limit, reflog } = useGraphStore.getState();
  return !fileHistoryPath && !limit && !reflog && rows.some((r) => r.hash === hash);
};

function bisectMenu(hash: string, isOnBranch: boolean): MenuItem[] {
  const status = useGraphStore.getState().repoState?.status;
  if (status?.bisect) {
    const mark = (verdict: 'good' | 'bad' | 'skip') => () => post({ type: 'markBisect', payload: { verdict, hash } });
    return [
      {
        label: 'Bisect',
        items: [
          { label: 'Mark as Good', action: mark('good') },
          { label: 'Mark as Bad', action: mark('bad') },
          { label: 'Skip', action: mark('skip') },
        ],
      },
    ];
  }
  if (!isOnBranch || !status?.head || status.head === hash) return [];
  const { head } = status;
  return [{ label: 'Find What Broke since Then (Bisect)…', action: () => post({ type: 'startBisect', payload: { good: hash, bad: head } }) }];
}

/** Actions on a file as it was at a commit. */
export function fileVersionMenu(hash: string, path: string): MenuItem[] {
  const payload = { hash, path };
  return [
    { label: 'Open', action: () => post({ type: 'openFileAtRevision', payload }) },
    { label: 'Compare with Working File', action: () => post({ type: 'compareWithWorkingFile', payload }) },
    { label: 'Blame', action: () => post({ type: 'blame', payload }) },
    { label: 'File History', action: () => showHistoryOf(path) },
    'separator',
    {
      label: 'Restore This Version',
      action: () => post({ type: 'restoreFile', payload: { to: hash, file: { path, status: 'M', insertions: 0, deletions: 0 }, side: 'after' } }),
    },
    { label: 'Save As…', action: () => post({ type: 'saveFileAs', payload }) },
    copy('Copy Path', path),
  ];
}

export function folderMenu(path: string): MenuItem[] {
  return [{ label: 'Folder History', action: () => showHistoryOf(`${path}/`) }, copy('Copy Path', path)];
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
      label: 'Show and Hide',
      items: [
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
        ...(repoState?.status.branch && !isCurrent
          ? [
              {
                label: `Show Only Commits Not in "${repoState.status.branch}"`,
                action: () => updateFilter({ from: `refs/heads/${repoState.status.branch}`, to: ref.fullName }, true),
              },
            ]
          : []),
      ],
    },
    { label: 'Earlier Positions (Reflog)', action: () => post({ type: 'requestReflog', payload: { ref: ref.fullName } }) },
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
