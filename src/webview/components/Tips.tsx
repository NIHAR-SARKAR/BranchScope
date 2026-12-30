import * as React from 'react';
import { setTip } from '../controller';
import { IconButton } from '../icons';
import { useGraphStore } from '../store/graphStore';

const tips = [
  {
    title: 'Search everything',
    text: 'Type words, a name, a file or a hash. The clock button searches the whole history, not only the commits loaded so far.',
  },
  {
    title: 'Right-click for more',
    text: 'Commits, branch labels, tags, stashes and files each have a menu with what you can do with them.',
  },
  {
    title: 'Drag a branch onto another',
    text: 'Take a branch label in the graph and drop it on another one to merge or rebase. You see the Git command before it runs.',
  },
  {
    title: 'You can go back',
    text: 'After a reset, a rebase or another change to the history, an Undo button appears at the top. Your uncommitted changes are kept.',
  },
];

/** A short introduction, shown until it was closed once. */
export const Tips: React.FC<{ onTrySearch: () => void }> = ({ onTrySearch }) => {
  const index = useGraphStore((s) => s.tip);
  const isEmpty = useGraphStore((s) => s.shown.rows.length === 0);
  if (index === null || isEmpty) return null;
  const { title, text } = tips[index];
  const isLast = index === tips.length - 1;
  return (
    <section className="tips" aria-label="Tips">
      <div aria-live="polite">
        <div className="tips-header">
          <strong className="grow">{title}</strong>
          <span className="muted">
            {index + 1} of {tips.length}
          </span>
          <IconButton icon="close" label="Close Tips" onClick={() => setTip(null)} />
        </div>
        <p>{text}</p>
      </div>
      <div className="tips-buttons">
        {index === 0 && (
          <button className="button" onClick={onTrySearch}>
            Try It
          </button>
        )}
        <span className="grow" />
        {index > 0 && (
          <button className="button" onClick={() => setTip(index - 1)}>
            Back
          </button>
        )}
        <button className="button primary" onClick={() => setTip(isLast ? null : index + 1)}>
          {isLast ? 'Done' : 'Next'}
        </button>
      </div>
    </section>
  );
};
