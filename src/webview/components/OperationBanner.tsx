import * as React from 'react';
import { UNCOMMITTED } from '../../shared/messages';
import { post, selectCommit } from '../controller';
import { useGraphStore } from '../store/graphStore';

/** Lets the user finish a merge, rebase, cherry-pick or revert that git has paused. */
export const OperationBanner: React.FC = () => {
  const status = useGraphStore((s) => s.repoState?.status);
  if (!status?.operation) return null;
  const { operation, conflicts } = status;
  return (
    <div className="banner">
      <span className="grow">
        <strong>A {operation} is in progress.</strong>{' '}
        {conflicts > 0
          ? `Resolve ${conflicts} conflicted file${conflicts === 1 ? '' : 's'} first.`
          : 'No conflicts left.'}
      </span>
      {conflicts > 0 && (
        <button className="button" onClick={() => selectCommit(UNCOMMITTED)}>
          Show Conflicts
        </button>
      )}
      {operation === 'merge' ? (
        // A merge ends with a commit, whose message is written in the commit panel.
        <button className="button primary" disabled={conflicts > 0} onClick={() => selectCommit(UNCOMMITTED)}>
          Commit…
        </button>
      ) : (
        <button className="button primary" disabled={conflicts > 0} onClick={() => post({ type: 'continueOperation' })}>
          Continue
        </button>
      )}
      {operation !== 'merge' && (
        <button className="button" onClick={() => post({ type: 'skipOperation' })}>
          Skip
        </button>
      )}
      <button className="button" onClick={() => post({ type: 'abortOperation' })}>
        Abort
      </button>
    </div>
  );
};
