import * as React from 'react';
import { useEffect } from 'react';
import { UNCOMMITTED, type GitCommit } from '../../shared/messages';
import { requestContaining } from '../controller';
import { useGraphStore } from '../store/graphStore';
import { formatFullDate } from '../utils/dateFormatter';
import { useRichText } from './RichText';

const MAX_REFS = 12;
const CARD_WIDTH = 320;

/** Explains a commit when pointing at it in the graph, including which branches contain it. */
export const HoverCard: React.FC<{ row: GitCommit; x: number; y: number }> = ({ row, x, y }) => {
  const isCommit = !row.stash && row.hash !== UNCOMMITTED;
  const renderText = useRichText();
  const containing = useGraphStore((s) => s.containing.get(row.hash));

  useEffect(() => {
    if (isCommit) requestContaining(row.hash);
  }, [isCommit, row.hash]);

  const width = Math.min(CARD_WIDTH, window.innerWidth - 16);
  const left = Math.max(8, Math.min(x, window.innerWidth - width - 8));
  const below = y < window.innerHeight / 2;
  return (
    <div className="hover-card" style={{ left, width, ...(below ? { top: y } : { bottom: window.innerHeight - y }) }}>
      <strong>{renderText(row.message)}</strong>
      {row.author && (
        <div className="muted">
          {row.author} • {formatFullDate(row.date)}
        </div>
      )}
      {isCommit && !containing && <div className="muted" style={{ marginTop: 6 }}>Looking up branches…</div>}
      {containing && (
        <>
          <div style={{ marginTop: 6 }}>{containing.inHead ? '✓ Included in HEAD' : 'Not included in HEAD'}</div>
          <div className="refs">
            {containing.refs.slice(0, MAX_REFS).map((name) => (
              <span key={name} className="ellipsis">{name}</span>
            ))}
            {containing.refs.length > MAX_REFS && <span>+{containing.refs.length - MAX_REFS} more</span>}
          </div>
        </>
      )}
    </div>
  );
};
