import * as React from 'react';
import { UNCOMMITTED, type GitCommit, type GitCommitDetail } from '../../shared/messages';
import { clearSelection, compareCommits, getSelectedRows, openFiles, post, revealCommit, showInGraph, updateUi } from '../controller';
import { IconButton } from '../icons';
import { useGraphStore } from '../store/graphStore';
import { formatFullDate } from '../../shared/dates';
import { Avatar } from './Avatar';
import { CommitPanel } from './CommitPanel';
import { showMenu } from './ContextMenu';
import { FileList } from './FileList';
import { FilesView } from './FilesView';
import { selectionMenu } from './menus';
import { pressable } from './pressable';
import { Resizer } from './Resizer';
import { useRichText } from './RichText';

const signatures: Record<string, string> = {
  G: '✓ Good signature',
  U: '✓ Good signature, unknown validity',
  X: 'Good signature that has expired',
  Y: 'Good signature made by an expired key',
  R: '✗ Good signature made by a revoked key',
  B: '✗ Bad signature',
  E: 'Signed, but the signature could not be checked',
};

/** Shows the selected row, tag, or comparison of two commits. */
export const DetailsPanel: React.FC<{ location: 'right' | 'bottom' }> = ({ location }) => {
  const isOpen = useGraphStore((s) => !!(s.selectedHash || s.comparison || s.tag));
  const comparison = useGraphStore((s) => s.comparison);
  const tag = useGraphStore((s) => s.tag);
  const isUncommitted = useGraphStore((s) => s.selectedHash === UNCOMMITTED);
  const isBrowsing = useGraphStore((s) => !!s.browse);
  const selectedCount = useGraphStore((s) => s.selection.length);
  const width = useGraphStore((s) => s.ui.detailsWidth);
  const height = useGraphStore((s) => s.ui.detailsHeight);
  if (!isOpen) return null;

  const isRight = location === 'right';
  const [title, content] = tag
    ? ['Tag', <Tag />]
    : comparison
      ? ['Comparison', <ComparisonView />]
      : selectedCount > 1
        ? ['Selection', <SelectionView />]
        : isBrowsing
          ? ['Files', <FilesView />]
        : isUncommitted
          ? ['Uncommitted Changes', <CommitPanel />]
          : ['Details', <Commit />];
  return (
    <>
      <Resizer
        className={`resizer ${isRight ? 'vertical' : 'horizontal'}`}
        axis={isRight ? 'x' : 'y'}
        onStart={() => (distance) => {
          if (isRight) updateUi({ detailsWidth: Math.max(260, Math.min(window.innerWidth * 0.7, width - distance)) });
          else updateUi({ detailsHeight: Math.max(120, Math.min(window.innerHeight * 0.75, height - distance)) });
        }}
      />
      <aside className="details" tabIndex={-1} style={isRight ? { width, maxWidth: '70%' } : { height, maxHeight: '75%' }} aria-label="Details">
        <div className="details-header">
          <strong className="grow">{title}</strong>
          <IconButton
            icon={isRight ? 'dockBottom' : 'dockRight'}
            label={isRight ? 'Move to the Bottom' : 'Move to the Right'}
            onClick={() => updateUi({ detailsLocation: isRight ? 'bottom' : 'right' })}
          />
          <IconButton icon="close" label="Close (Escape)" onClick={clearSelection} />
        </div>
        <div className="details-body">{content}</div>
      </aside>
    </>
  );
};

const CommitLink: React.FC<{ hash: string }> = ({ hash }) =>
  hash === UNCOMMITTED ? (
    <span>Working tree</span>
  ) : (
    <button className="link" title="Go to this commit" onClick={() => revealCommit(hash)}>
      {hash.slice(0, 7)}
    </button>
  );

const Tag: React.FC = () => {
  const tag = useGraphStore((s) => s.tag)!;
  const renderText = useRichText();
  return (
    <>
      <h2>{tag.name}</h2>
      <Person name={tag.tagger} email={tag.email} date={tag.date} />
      <div className="message-body">{renderText(tag.message)}</div>
    </>
  );
};

const ComparisonView: React.FC = () => {
  const { from, to, stats, files } = useGraphStore((s) => s.comparison)!;
  return (
    <>
      <h2>
        <CommitLink hash={from} /> → <CommitLink hash={to} />
      </h2>
      <FileList key={`${from}..${to}`} from={from} patchFrom={from} to={to} stats={stats} files={files} />
    </>
  );
};

const SelectionView: React.FC = () => {
  // Read again whenever one of these changes.
  useGraphStore((s) => s.selection);
  useGraphStore((s) => s.rows);
  const renderText = useRichText();
  const rows = getSelectedRows();
  if (rows.length < 3) return <div className="muted">Loading…</div>;
  return (
    <>
      <h2>{rows.length} commits selected</h2>
      <div className="actions">
        <button className="button primary" onClick={() => compareCommits(rows[rows.length - 1].hash, rows[0].hash)}>
          Compare Oldest with Newest
        </button>
        <button className="button" onClick={(e) => showMenu(e, selectionMenu())}>
          More Actions…
        </button>
      </div>
      {rows.map((row) => (
        <div key={row.hash} className="file" title={row.message} onClick={() => revealCommit(row.hash)} {...pressable(() => revealCommit(row.hash))}>
          <span className="link">{row.shortHash}</span>
          <span className="grow ellipsis">{renderText(row.message)}</span>
        </div>
      ))}
    </>
  );
};

const Person: React.FC<{ name: string; email: string; date: string }> = ({ name, email, date }) => (
  <div className="person">
    <Avatar name={name} email={email} large />
    <div className="grow">
      <div className="ellipsis">
        <strong>{name}</strong> <a href={`mailto:${email}`}>{email}</a>
      </div>
      <div className="muted">{formatFullDate(date)}</div>
    </div>
  </div>
);

const toRow = (detail: GitCommitDetail): GitCommit => ({ ...detail, shortHash: detail.hash.slice(0, 7), refs: [] });

const Commit: React.FC = () => {
  const shownRow = useGraphStore((s) => s.rows.find((r) => r.hash === s.selectedHash));
  const detail = useGraphStore((s) => s.detail);
  const isInGraph = useGraphStore((s) => !!shownRow && !s.reflog && !s.fileHistoryPath && !s.limit);
  // Commits opened from a list or the reflog are not always in the graph.
  const row = shownRow ?? (detail && toRow(detail));
  const renderText = useRichText();
  if (!row) return <div className="muted">Loading…</div>;

  const isCommit = !row.stash;
  return (
    <>
      <h2>{renderText(row.message)}</h2>
      {detail?.body && <div className="message-body">{renderText(detail.body)}</div>}
      {isCommit && <Person name={row.author} email={row.email} date={row.date} />}

      <div className="facts">
        <span>{row.stash ? 'Stash' : 'Commit'}</span>
        <span>
          <button className="link" title="Copy the full hash" onClick={() => post({ type: 'copyText', payload: { text: row.hash } })}>
            {row.hash.slice(0, 12)}
          </button>
        </span>
        {row.parents.length > 0 && (
          <>
            <span>{row.stash ? 'Based on' : row.parents.length > 1 ? 'Parents' : 'Parent'}</span>
            <span style={{ display: 'flex', gap: 8 }}>
              {row.parents.map((p) => (
                <CommitLink key={p} hash={p} />
              ))}
            </span>
          </>
        )}
        {isCommit && detail && (detail.committer !== row.author || detail.committerEmail !== row.email) && (
          <>
            <span>Committer</span>
            <span title={formatFullDate(detail.commitDate)}>{detail.committer}</span>
          </>
        )}
        {detail && signatures[detail.signature] && (
          <>
            <span>Signature</span>
            <span>{signatures[detail.signature]}</span>
          </>
        )}
      </div>

      {isCommit && (
        <div className="actions">
          <button className="button" onClick={() => openFiles(row.hash)}>
            Browse Files
          </button>
          {!isInGraph && (
            <button className="button" onClick={() => showInGraph(row.hash)}>
              Show in Graph
            </button>
          )}
        </div>
      )}

      {row.stash && (
        <div className="actions">
          <button className="button primary" onClick={() => post({ type: 'stashApply', payload: { stash: row.stash! } })}>
            Apply
          </button>
          <button className="button" onClick={() => post({ type: 'stashPop', payload: { stash: row.stash! } })}>
            Pop
          </button>
          <button className="button" onClick={() => post({ type: 'stashDrop', payload: { stash: row.stash! } })}>
            Drop…
          </button>
        </div>
      )}

      {detail ? (
        <FileList key={row.hash} from={detail.parents[0]} patchFrom={row.stash ? detail.parents[0] : undefined} to={detail.hash} stats={detail.stats} files={detail.changedFiles} />
      ) : (
        <div className="muted">Loading…</div>
      )}
      {isCommit && row.parents.length > 1 && <p className="muted">Changes are relative to the first parent.</p>}
    </>
  );
};
