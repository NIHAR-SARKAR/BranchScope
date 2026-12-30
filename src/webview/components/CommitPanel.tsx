import * as React from 'react';
import { useState } from 'react';
import type { ChangedFile, ConflictFile, WorkingTree } from '../../shared/messages';
import { commit, getCommitPlan, post, setAmend, setStaged, updateForm } from '../controller';
import { Icon, IconButton } from '../icons';
import { useGraphStore } from '../store/graphStore';
import { ignorePatterns } from '../utils/ignorePatterns';
import { showMenu, type MenuItem } from './ContextMenu';
import { pressable } from './pressable';

/** Longer subjects are cut off in many places that show commits. */
const SUBJECT_LIMIT = 72;
/** Drawing tens of thousands of files, e.g. of a forgotten dependency folder, would block the graph. */
const MAX_LISTED = 300;

const statusNames: Record<ChangedFile['status'], string> = {
  A: 'Added',
  M: 'Modified',
  D: 'Deleted',
  R: 'Renamed',
  C: 'Copied',
  T: 'Type changed',
  U: 'Untracked',
};

/** Shows the uncommitted changes, and commits them. */
export const CommitPanel: React.FC = () => {
  const workingTree = useGraphStore((s) => s.workingTree);
  const operation = useGraphStore((s) => s.repoState?.status.operation);
  const isEditing = useGraphStore((s) => !!s.repoState?.status.rebase?.isEditing);
  if (!workingTree) return <div className="muted">Loading…</div>;
  const { staged, unstaged, conflicts } = workingTree;
  return (
    <>
      {operation && operation !== 'merge' && (
        <p className="muted">
          A {operation} is in progress. Stage your changes, then choose <strong>Continue</strong> above.
          {isEditing && ' That adds them to the last commit. To make separate commits instead, commit here first.'}
        </p>
      )}
      {(!operation || operation === 'merge' || isEditing) && <CommitFormView />}
      {conflicts.length > 0 && <Conflicts {...workingTree} />}
      {staged.length > 0 && <FileSection title="Staged" files={staged} staged />}
      {unstaged.length > 0 && <FileSection title="Changes" files={unstaged} staged={false} />}
      {staged.length + unstaged.length + conflicts.length === 0 && <p className="muted">There are no uncommitted changes.</p>}
    </>
  );
};

const CommitFormView: React.FC = () => {
  const form = useGraphStore((s) => s.commitForm);
  const workingTree = useGraphStore((s) => s.workingTree)!;
  const hasRemote = useGraphStore((s) => (s.repoState?.remotes.length ?? 0) > 0);
  const hasCommits = useGraphStore((s) => !!s.repoState?.status.head);
  const isMerging = useGraphStore((s) => s.repoState?.status.operation === 'merge');
  const [showMore, setShowMore] = useState(!!(form.newBranch || form.author || form.date));

  const plan = getCommitPlan();
  const authorError = form.author.trim() && !/^[^<>]+ <[^<>\s]+>$/.test(form.author.trim());
  const canCommit = !!plan && !!form.message.trim() && !authorError;
  const subjectLength = form.message.split('\n')[0].length;

  const recentMessages = (): MenuItem[] =>
    workingTree.recentMessages.map((message) => ({
      label: message.split('\n')[0].slice(0, 80),
      action: () => updateForm({ message }),
    }));

  return (
    <div className="commit-form">
      <textarea
        className="input"
        rows={4}
        aria-label="Commit message"
        placeholder="Commit message (Ctrl+Enter to commit)"
        value={form.message}
        onChange={(e) => updateForm({ message: e.target.value })}
        onKeyDown={(e) => {
          if (e.key !== 'Enter' || !(e.ctrlKey || e.metaKey)) return;
          e.preventDefault();
          if (canCommit) commit(false);
        }}
      />
      <div className="commit-options">
        <IconButton
          icon="clock"
          label="Recent Messages"
          disabled={workingTree.recentMessages.length === 0}
          onClick={(e) => showMenu(e, recentMessages())}
        />
        {hasCommits && !isMerging && (
          <Check label="Amend" title="Replace the last commit" checked={form.amend} onChange={setAmend} />
        )}
        <Check label="Sign-off" title="Add a Signed-off-by line" checked={form.signOff} onChange={(signOff) => updateForm({ signOff })} />
        <button className="chip" aria-expanded={showMore} onClick={() => setShowMore(!showMore)}>
          {showMore ? 'Fewer Options' : 'More Options'}
        </button>
        <span className="grow" />
        {subjectLength > 0 && (
          <span
            className={subjectLength > SUBJECT_LIMIT ? 'modified' : 'muted'}
            title={`Length of the first line. More than ${SUBJECT_LIMIT} characters are often cut off.`}
          >
            {subjectLength}/{SUBJECT_LIMIT}
          </span>
        )}
      </div>
      {showMore && (
        <div className="commit-more">
          <label className="field">
            Commit to a new branch
            <input className="input" type="text" spellCheck={false} placeholder="Current branch" value={form.newBranch} onChange={(e) => updateForm({ newBranch: e.target.value })} />
          </label>
          <label className="field">
            Author
            <input className="input" type="text" spellCheck={false} placeholder="Name <email>" value={form.author} onChange={(e) => updateForm({ author: e.target.value })} />
            {authorError && <span className="hint deleted">Write it as: Name &lt;email&gt;</span>}
          </label>
          <label className="field">
            Date
            <input className="input" type="datetime-local" step={1} value={form.date} onChange={(e) => updateForm({ date: e.target.value })} />
          </label>
        </div>
      )}
      {form.amend && workingTree.headPushedTo && (
        <div className="note warning">The last commit is already on {workingTree.headPushedTo}. Amending it means you have to force push.</div>
      )}
      <div className="actions">
        <button
          className="button primary"
          disabled={!canCommit}
          title={plan?.stage.length ? 'Nothing is staged, so all changes are committed' : 'Commit the staged changes (Ctrl+Enter)'}
          onClick={() => commit(false)}
        >
          {plan?.label ?? 'Commit'}
        </button>
        {hasRemote && (
          <button className="button" disabled={!canCommit} onClick={() => commit(true)}>
            {form.amend ? 'Amend' : 'Commit'} & Push
          </button>
        )}
        {workingTree.staged.length + workingTree.unstaged.length > 0 && (
          <button className="button" onClick={() => post({ type: 'stashChanges' })}>
            Stash…
          </button>
        )}
      </div>
    </div>
  );
};

const Check: React.FC<{ label: string; title: string; checked: boolean; onChange: (checked: boolean) => void }> = ({ label, title, checked, onChange }) => (
  <label className="check" title={title}>
    <input type="checkbox" checked={checked} onChange={(e) => onChange(e.target.checked)} />
    {label}
  </label>
);

/** Part of a line that reacts to clicks as a whole; this makes it work with the keyboard. */
const FileName: React.FC<{ path: string; onPress: () => void }> = ({ path, onPress }) => {
  const parts = path.split('/');
  // Another repository inside this one is listed as a folder.
  const name = parts.pop() || `${parts.pop()}/`;
  return (
    <span className="file-name grow ellipsis" {...pressable(onPress)}>
      {name} <span className="muted folder-name">{parts.join('/')}</span>
    </span>
  );
};

const FileSection: React.FC<{ title: string; files: ChangedFile[]; staged: boolean }> = ({ title, files, staged }) => {
  const [showAll, setShowAll] = useState(false);
  const shown = showAll ? files : files.slice(0, MAX_LISTED);

  const open = (file: ChangedFile) => post({ type: 'openWorkingTreeDiff', payload: { file, staged } });

  const fileMenu = (file: ChangedFile): MenuItem[] => {
    const isUntracked = file.status === 'U';
    return [
      { label: isUntracked ? 'Open File' : 'View Changes', action: () => open(file) },
      ...(isUntracked || file.status === 'D' ? [] : [{ label: 'Open File', action: () => post({ type: 'openFile', payload: { path: file.path } }) }]),
      'separator',
      { label: staged ? 'Unstage' : 'Stage', action: () => setStaged([file], !staged) },
      ...(!staged && (file.status === 'M' || file.status === 'R')
        ? [{ label: 'Stage Parts of This File…', action: () => post({ type: 'stageLines', payload: { file } }) }]
        : []),
      ...(!staged && isUntracked
        ? [
            'separator' as const,
            ...ignorePatterns(file.path).map(({ label, pattern }) => ({ label, action: () => post({ type: 'ignore', payload: { pattern } }) })),
          ]
        : []),
      'separator',
      { label: 'Copy Path', action: () => post({ type: 'copyText', payload: { text: file.path } }) },
      ...(staged
        ? []
        : [
            'separator' as const,
            {
              label: isUntracked ? 'Delete…' : 'Discard Changes…',
              danger: true,
              action: () => post({ type: 'discardFiles', payload: { files: [file] } }),
            },
          ]),
    ];
  };

  return (
    <section>
      <div className="files-header">
        <input
          type="checkbox"
          checked={staged}
          aria-label={staged ? 'Unstage all' : 'Stage all'}
          title={staged ? 'Unstage All' : 'Stage All'}
          onChange={() => setStaged(files, !staged)}
        />
        <strong className="grow">
          {title} <span className="muted">{files.length}</span>
        </strong>
        {!staged && (
          <button className="chip" onClick={() => post({ type: 'discardFiles', payload: { files } })}>
            Discard All…
          </button>
        )}
      </div>
      {shown.map((file) => (
        <div
          key={file.path}
          className="file"
          title={`${statusNames[file.status]}: ${file.oldPath ? `${file.oldPath} → ` : ''}${file.path}`}
          onClick={() => open(file)}
          onContextMenu={(e) => showMenu(e, fileMenu(file))}
        >
          <input
            type="checkbox"
            checked={staged}
            aria-label={`${staged ? 'Unstage' : 'Stage'} ${file.path}`}
            onClick={(e) => e.stopPropagation()}
            onChange={() => setStaged([file], !staged)}
          />
          <span className={`status status-${file.status}`}>{file.status}</span>
          <FileName path={file.path} onPress={() => open(file)} />
          {!!file.insertions && <span className="added">+{file.insertions}</span>}
          {!!file.deletions && <span className="deleted">−{file.deletions}</span>}
        </div>
      ))}
      {files.length > shown.length && (
        <button className="chip" onClick={() => setShowAll(true)}>
          Show {files.length - shown.length} More
        </button>
      )}
    </section>
  );
};

const Conflicts: React.FC<WorkingTree> = ({ conflicts, ours, theirs }) => {
  const resolve = (files: ConflictFile[], using: 'ours' | 'theirs' | 'file') => post({ type: 'resolveConflicts', payload: { files, using } });

  const describe = (file: ConflictFile) => {
    if (file.oursDeleted && file.theirsDeleted) return 'Deleted on both sides';
    if (file.oursDeleted) return `Not in ${ours}, changed in ${theirs}`;
    if (file.theirsDeleted) return `Changed in ${ours}, not in ${theirs}`;
    return 'Changed on both sides';
  };

  const sides = (files: ConflictFile[]): MenuItem[] => [
    { label: `Use ${ours}`, action: () => resolve(files, 'ours') },
    { label: `Use ${theirs}`, action: () => resolve(files, 'theirs') },
  ];

  return (
    <section>
      <div className="files-header">
        <Icon name="commit" size={13} />
        <strong className="grow modified">
          Conflicts <span className="muted">{conflicts.length}</span>
        </strong>
        {conflicts.length > 1 && (
          <button className="chip" onClick={(e) => showMenu(e, sides(conflicts))}>
            Resolve All
          </button>
        )}
      </div>
      {conflicts.map((file) => {
        const canMerge = !file.oursDeleted && !file.theirsDeleted;
        const open = () => post({ type: canMerge ? 'openMergeEditor' : 'openFile', payload: { path: file.path } });
        return (
          <div key={file.path} className="conflict">
            <div
              className="file"
              title={file.path}
              onClick={open}
              onContextMenu={(e) =>
                showMenu(e, [...sides([file]), 'separator', { label: 'Copy Path', action: () => post({ type: 'copyText', payload: { text: file.path } }) }])
              }
            >
              <span className="status modified">!</span>
              <FileName path={file.path} onPress={open} />
            </div>
            <div className="hint">{describe(file)}</div>
            <div className="conflict-actions">
              <button className="chip ellipsis" title={`Keep the version of ${ours}`} onClick={() => resolve([file], 'ours')}>
                Use {ours}
              </button>
              <button className="chip ellipsis" title={`Keep the version of ${theirs}`} onClick={() => resolve([file], 'theirs')}>
                Use {theirs}
              </button>
              {canMerge && (
                <button className="chip" onClick={open}>
                  Merge Editor
                </button>
              )}
              <button className="chip" title="Keep the file as it is now" onClick={() => resolve([file], 'file')}>
                Mark Resolved
              </button>
            </div>
          </div>
        );
      })}
    </section>
  );
};
