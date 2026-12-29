import * as React from 'react';
import { post, revealCommit } from '../controller';
import { useGraphStore } from '../store/graphStore';

const plural = (count: number, noun: string) => `${count} ${noun}${count === 1 ? '' : 's'}`;

/** Asks about the commit that is checked out while searching for the one that broke something. */
export const BisectBanner: React.FC = () => {
  const status = useGraphStore((s) => s.repoState?.status);
  const bisect = status?.bisect;
  if (!bisect) return null;
  const { suspects, remaining, steps } = bisect;
  const mark = (verdict: 'good' | 'bad' | 'skip') => post({ type: 'markBisect', payload: { verdict } });
  const link = (hash: string) => (
    <button className="link" title="Go to this commit" onClick={() => revealCommit(hash)}>
      {hash.slice(0, 7)}
    </button>
  );
  const stop = (
    <button className={`button ${suspects ? 'primary' : ''}`} title={`Checks out ${bisect.start || 'where you started'} again`} onClick={() => post({ type: 'stopBisect' })}>
      {suspects ? 'Finish' : 'Stop'}
    </button>
  );

  if (suspects) {
    return (
      <div className="banner">
        <span className="grow">
          {suspects.length === 1 ? (
            <>
              <strong>Found it.</strong> {link(suspects[0].hash)} {suspects[0].subject} is the first bad commit.
            </>
          ) : (
            <>
              <strong>It is one of these {suspects.length} commits,</strong> but the skipped ones could not be tested:{' '}
              {suspects.map((s) => (
                <React.Fragment key={s.hash}>{link(s.hash)} </React.Fragment>
              ))}
            </>
          )}
        </span>
        {stop}
      </div>
    );
  }
  return (
    <div className="banner">
      <span className="grow">
        <strong>Bisecting.</strong>{' '}
        {status.head && remaining !== undefined ? (
          <>
            Does {link(status.head)} work? {plural(remaining, 'commit')} left, about {plural(steps ?? 0, 'more step')}.
          </>
        ) : (
          'Mark one commit that works and one that does not, from their menus in the graph.'
        )}
      </span>
      <button className="button primary" onClick={() => mark('good')}>
        Good
      </button>
      <button className="button primary danger" onClick={() => mark('bad')}>
        Bad
      </button>
      <button className="button" title="This commit cannot be tested" onClick={() => mark('skip')}>
        Skip
      </button>
      {stop}
    </div>
  );
};
