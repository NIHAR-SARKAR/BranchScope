import * as React from 'react';
import { useState } from 'react';
import type { GitCommit, ReflogEntry } from '../../shared/messages';
import { closeReflog, post, selectCommit } from '../controller';
import { IconButton } from '../icons';
import { useGraphStore } from '../store/graphStore';
import { formatDate, formatFullDate } from '../utils/dateFormatter';
import { showMenu } from './ContextMenu';
import { rowMenu } from './menus';

const toRow = (entry: ReflogEntry): GitCommit => ({ ...entry, commitDate: entry.date, refs: [] });

/** Lists where a branch or HEAD has been, to bring back commits that got lost. */
export const ReflogView: React.FC = () => {
  const { ref, entries } = useGraphStore((s) => s.reflog)!;
  const selectedHash = useGraphStore((s) => s.selectedHash);
  const dateFormat = useGraphStore((s) => s.settings.dateFormat);
  const [onlyLost, setOnlyLost] = useState(false);
  const lost = entries.filter((e) => e.isLost).length;
  const name = ref === 'HEAD' ? 'HEAD' : ref.replace(/^refs\/(heads|remotes)\//, '');
  return (
    <section className="reflog" aria-label="Reflog">
      <header>
        <div className="grow">
          <h2>Earlier positions of {name}</h2>
          <p className="muted">
            Git remembers these for some weeks, on this computer only. To get lost commits back, create a branch there.
          </p>
        </div>
        <IconButton icon="close" label="Back to the Graph" onClick={closeReflog} />
      </header>
      {lost > 0 && (
        <label className="check">
          <input type="checkbox" checked={onlyLost} onChange={(e) => setOnlyLost(e.target.checked)} />
          Only positions that no branch or tag includes any more ({lost})
        </label>
      )}
      <div className="reflog-list">
        {entries.length === 0 && <p className="muted">Git has no earlier positions of {name}.</p>}
        {entries
          .filter((e) => e.isLost || !onlyLost)
          .map((entry) => (
            <div
              key={entry.name}
              className={`reflog-entry ${entry.hash === selectedHash ? 'selected' : ''}`}
              role="button"
              tabIndex={0}
              onClick={() => selectCommit(entry.hash)}
              onKeyDown={(e) => e.target === e.currentTarget && e.key === 'Enter' && selectCommit(entry.hash)}
              onContextMenu={(e) => showMenu(e, rowMenu(toRow(entry)))}
            >
              <span className="link" title={entry.name}>
                {entry.shortHash}
              </span>
              <span className="grow">
                <div className="ellipsis" title={entry.action}>
                  {entry.action || entry.message}
                </div>
                <div className="ellipsis muted">{entry.message}</div>
              </span>
              {entry.isLost && (
                <span className="mark mark-lost" title="No branch or tag includes this commit any more">
                  lost
                </span>
              )}
              <span className="muted" title={formatFullDate(entry.date)}>
                {formatDate(entry.date, dateFormat)}
              </span>
              <button
                className="chip"
                onClick={(e) => {
                  e.stopPropagation();
                  post({ type: 'createBranch', payload: { hash: entry.hash } });
                }}
              >
                Create Branch…
              </button>
            </div>
          ))}
      </div>
    </section>
  );
};
