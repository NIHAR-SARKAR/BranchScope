import type { ReactNode } from 'react';
import type { BranchMap, Dashboard, DashboardCommit, DashboardToExt, OpenSections, SectionId } from '../../shared/dashboard';

type Send = (message: DashboardToExt) => void;

/** Longer lists are cut off, so that the panel stays quick. */
const MAX_FILES = 300;

const count = (n: number, noun: string, plural = `${noun}s`) => `${n} ${n === 1 ? noun : plural}`;

export function DashboardView({ data, open, send }: { data: Dashboard; open: OpenSections; send: Send }) {
  const section = (id: SectionId, title: string, peek: ReactNode, body: ReactNode, actions?: ReactNode) => (
    <details className={`section ${id}`} open={open[id]} onToggle={(e) => e.currentTarget.open !== open[id] && send({ type: 'toggle', payload: { section: id, open: e.currentTarget.open } })}>
      <summary>
        <span>{title}</span>
        <span className="peek">{peek}</span>
      </summary>
      <div className="list">{body}</div>
      {actions}
    </details>
  );

  const unstagedOnly = data.changes - new Set(data.files.filter((f) => f.staged).map((f) => f.path)).size;

  return (
    <main>
      <button className="graph" onClick={() => send({ type: 'openGraph' })}>
        <GraphIcon />
        <span>
          <b>Open Commit Graph</b>
          <small>History, search, rebase and more</small>
        </span>
        <span className="arrow" aria-hidden="true">
          →
        </span>
      </button>

      <div className="card">
        <h1 title={data.title}>{data.title}</h1>
        <div className="muted">{data.subtitle}</div>
        {data.map && <MapDrawing map={data.map} />}
        {data.hasRemote && (
          <div className="buttons">
            <SyncButton data={data} send={send} />
          </div>
        )}
      </div>

      {data.operation && (
        <button className="warning" onClick={() => send({ type: 'commit' })}>
          A {data.operation.name} is in progress · {data.operation.conflicts ? count(data.operation.conflicts, 'conflict') : 'continue in the graph'}
        </button>
      )}

      <div className="stats">
        <div className="changed">
          <b>{data.changes}</b>changed
        </div>
        <div className="ahead">
          <b>{data.upstream ? data.ahead : (data.map?.ahead ?? 0)}</b>to push
        </div>
        <div className="behind">
          <b>{data.behind}</b>to pull
        </div>
      </div>

      {section(
        'changes',
        'Changes',
        data.changes ? count(data.changes, 'file') : 'clean',
        data.files.length ? (
          <>
            {data.files.slice(0, MAX_FILES).map((file) => (
              <button className="row" key={`${file.staged}:${file.path}`} title={`${file.path}${file.staged ? ' (staged)' : ''}`} onClick={() => send({ type: 'openFile', payload: { path: file.path, staged: file.staged } })}>
                <span className={`status s${file.status === '!' ? 'conflict' : file.status}`}>{file.status}</span>
                <span className="text">
                  {file.path.slice(file.path.lastIndexOf('/') + 1)} <span className="muted">{file.path.slice(0, Math.max(0, file.path.lastIndexOf('/')))}</span>
                </span>
                {file.staged && <span className="muted">staged</span>}
                {file.insertions > 0 && <span className="added">+{file.insertions}</span>}
                {file.deletions > 0 && <span className="removed">−{file.deletions}</span>}
              </button>
            ))}
            {data.files.length > MAX_FILES && <div className="empty">{data.files.length - MAX_FILES} more in the graph</div>}
          </>
        ) : (
          <div className="empty">Nothing to commit</div>
        ),
        data.changes > 0 && (
          <div className="buttons">
            <button className="primary" onClick={() => send({ type: 'commit' })}>
              Commit{unstagedOnly === 0 ? ' staged' : '…'}
            </button>
            <button onClick={() => send({ type: 'stash' })}>Stash</button>
          </div>
        )
      )}

      {section(
        'commits',
        'Recent commits',
        `${data.commits.length}${data.hasOlder ? '+' : ''}`,
        <Commits commits={data.commits} send={send} />,
        <button className="link" onClick={() => send({ type: 'openGraph' })}>
          Show all in the graph →
        </button>
      )}

      {data.incoming.length > 0 && section('incoming', 'To pull', count(data.behind, 'commit'), <Commits commits={data.incoming} send={send} />)}

      {section('activity', 'Activity', `${data.activity.reduce((a, b) => a + b, 0)} in ${data.activity.length} days`, <Activity days={data.activity} />)}

      {section(
        'branches',
        'Branches',
        data.branches.length,
        data.branches.map((branch) => (
          <button className="row" key={branch.name} title={`Show ${branch.name} in the graph\nLast commit ${branch.when}`} aria-current={branch.current || undefined} onClick={() => send({ type: 'openCommit', payload: { hash: branch.hash } })}>
            <span className="text">{branch.name}</span>
            {branch.ahead > 0 && <span className="added">↑{branch.ahead}</span>}
            {branch.behind > 0 && <span className="behind">↓{branch.behind}</span>}
            <span className="muted">{branch.current ? 'checked out' : branch.merged ? 'merged' : branch.when}</span>
          </button>
        ))
      )}

      {data.stashes.length > 0 &&
        section(
          'stashes',
          'Stashes',
          data.stashes.length,
          data.stashes.map((stash) => (
            <div className="row" key={stash.hash}>
              <button className="text plain" title={`Show in the graph\n${stash.message}\n${stash.when}`} onClick={() => send({ type: 'openCommit', payload: { hash: stash.hash } })}>
                {stash.message}
              </button>
              <button className="link" aria-label={`Apply stash ${stash.message}`} onClick={() => send({ type: 'applyStash', payload: { hash: stash.hash } })}>
                Apply
              </button>
            </div>
          ))
        )}
    </main>
  );
}

/** Three branches of a commit graph. */
function GraphIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      <path d="M6 7v10M6 16c0-5 6-3 6-8M6 17c3 0 12 1 12-5" />
      <circle cx="6" cy="5" r="2.5" />
      <circle cx="6" cy="19" r="2.5" />
      <circle cx="12.5" cy="6.5" r="2.5" />
      <circle cx="18" cy="10" r="2.5" />
    </svg>
  );
}

function SyncButton({ data, send }: { data: Dashboard; send: Send }) {
  const [type, label]: ['fetch' | 'pull' | 'push', string] = data.behind
    ? ['pull', `↓ Pull ${data.behind}`]
    : data.ahead
      ? ['push', `↑ Push ${data.ahead}`]
      : !data.upstream && !data.isDetached
        ? ['push', '↑ Publish branch']
        : ['fetch', '⟳ Fetch'];
  return (
    <button onClick={() => send({ type })}>
      {label}
    </button>
  );
}

function Commits({ commits, send }: { commits: DashboardCommit[]; send: Send }) {
  if (!commits.length) return <div className="empty">No commits yet</div>;
  return (
    <>
      {commits.map((commit) => (
        <button
          className="row"
          key={commit.hash}
          title={commit.tooltip}
          onClick={() => send({ type: 'openCommit', payload: { hash: commit.hash } })}
          // Gives the right-click menu its "Copy Hash".
          data-vscode-context={JSON.stringify({ webviewSection: 'commit', hash: commit.hash, preventDefaultContextMenuItems: true })}
        >
          <span className={`chip ${commit.type}`}>{commit.type}</span>
          <span className="text">{commit.title}</span>
          {commit.isUnpushed && (
            <span className="added" role="img" aria-label="not pushed">
              ↑
            </span>
          )}
          <span className="muted">{commit.when}</span>
        </button>
      ))}
    </>
  );
}

function Activity({ days }: { days: number[] }) {
  const most = Math.max(1, ...days);
  const label = (n: number, index: number) => {
    const age = days.length - 1 - index;
    return `${count(n, 'commit')} ${age === 0 ? 'today' : age === 1 ? 'yesterday' : `${age} days ago`}`;
  };
  return (
    <>
      <div className="bars" role="img" aria-label={days.map(label).join(', ')}>
        {days.map((n, i) => (
          <i key={i} title={label(n, i)} style={{ height: `${Math.max(4, (n / most) * 100)}%` }} className={n ? '' : 'none'} />
        ))}
      </div>
      <div className="axis muted">
        <span>{days.length} days ago</span>
        <span>today</span>
      </div>
    </>
  );
}

/** A small drawing of where the branch left the base and how far each has moved. */
function MapDrawing({ map }: { map: BranchMap }) {
  const { base, ahead, behind, isUpstream } = map;
  const own = Math.min(ahead, 6);
  const newer = Math.min(behind, 4);
  const ownX = Array.from({ length: own }, (_, i) => (own === 1 ? 238 : 138 + (i * 100) / (own - 1)));
  const newerX = Array.from({ length: newer }, (_, i) => 156 + i * 28);
  const ownText = ahead ? (isUpstream ? `${ahead} to push` : `your ${count(ahead, 'commit')}`) : `no commits of its own`;
  const baseText = behind ? `${base}: ${behind} newer` : base;
  return (
    <svg viewBox="0 0 260 80" role="img" aria-label={`${ownText}; ${behind ? `${base} has ${count(behind, 'newer commit')}` : `up to date with ${base}`}`}>
      <path className="base" d="M6 58H254" />
      {[20, 48, 76].map((x) => (
        <circle className="base" key={x} cx={x} cy="58" r="5" />
      ))}
      {newerX.map((x) => (
        <circle className="base" key={x} cx={x} cy="58" r="5" />
      ))}
      {own > 0 && (
        <>
          <path className="own" d={`M76 58C104 58 104 22 132 22H${ownX[own - 1]}`} />
          {ownX.map((x) => (
            <circle className="own" key={x} cx={x} cy="22" r="5" />
          ))}
        </>
      )}
      <circle className="head" cx={own ? ownX[own - 1] : 76} cy={own ? 22 : 58} r="9" />
      <text x="250" y="10" textAnchor="end">
        {ownText}
      </text>
      <text className="muted" x="250" y="77" textAnchor="end">
        {baseText.length > 38 ? `${baseText.slice(0, 37)}…` : baseText}
      </text>
    </svg>
  );
}
