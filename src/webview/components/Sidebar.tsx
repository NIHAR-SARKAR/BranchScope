import * as React from 'react';
import { useMemo, useState } from 'react';
import type { GitBranch, GitStash } from '../../shared/messages';
import { post, revealCommit, setHiddenRefs, toggleRemotes } from '../controller';
import { Icon, IconButton } from '../icons';
import { useGraphStore } from '../store/graphStore';
import { getBranchColor } from '../utils/colorManager';
import { matchesGlob } from '../utils/glob';
import { showMenu } from './ContextMenu';
import { refLabel, refMenu, rowMenu } from './menus';
import { pressable } from './pressable';

const NO_BRANCHES: GitBranch[] = [];
const NO_STASHES: GitStash[] = [];

/** Lists branches, tags and stashes. `colors` holds the graph colour of each loaded commit. */
export const Sidebar: React.FC<{ colors: Map<string, string> }> = ({ colors }) => {
  const branches = useGraphStore((s) => s.repoState?.branches ?? NO_BRANCHES);
  const stashes = useGraphStore((s) => s.repoState?.stashes ?? NO_STASHES);
  const rows = useGraphStore((s) => s.rows);
  const hiddenRefs = useGraphStore((s) => s.hiddenRefs);
  const showRemotes = useGraphStore((s) => s.showRemotes);
  const patterns = useGraphStore((s) => s.settings.branchPatterns);
  const [filter, setFilter] = useState('');

  const matches = (text: string) => text.toLowerCase().includes(filter.trim().toLowerCase());
  const tags = useMemo(
    () => rows.flatMap((row) => row.refs.filter((r) => r.type === 'tag').map((ref) => ({ ref, hash: row.hash }))),
    [rows]
  );

  const showOnly = (isShown: (branch: GitBranch) => boolean) =>
    setHiddenRefs(new Set(branches.filter((b) => !isShown(b)).map((b) => b.fullName)));

  const renderBranch = (branch: GitBranch) => {
    const isHidden = hiddenRefs.has(branch.fullName);
    return (
      <div
        key={branch.fullName}
        className={`side-item ${isHidden ? 'hidden-ref' : ''} ${branch.current ? 'current' : ''}`}
        title={refLabel(branch)}
        onClick={() => !isHidden && revealCommit(branch.hash)}
        onDoubleClick={() => !branch.current && post({ type: 'checkoutBranch', payload: { ref: branch } })}
        onContextMenu={(e) => showMenu(e, refMenu(branch))}
      >
        <span className="dot" style={{ background: colors.get(branch.hash) ?? getBranchColor(branch.name) }} />
        <span className="grow ellipsis" aria-current={branch.current || undefined} aria-disabled={isHidden || undefined} {...pressable(() => !isHidden && revealCommit(branch.hash))}>
          {refLabel(branch)}
        </span>
        {!!branch.behind && <span className="count" title={`${branch.behind} to pull`}>↓{branch.behind}</span>}
        {!!branch.ahead && <span className="count" title={`${branch.ahead} to push`}>↑{branch.ahead}</span>}
        <IconButton
          icon={isHidden ? 'eyeOff' : 'eye'}
          label={isHidden ? 'Show in Graph' : 'Hide in Graph'}
          onClick={(e) => {
            e.stopPropagation();
            const next = new Set(hiddenRefs);
            if (!next.delete(branch.fullName)) next.add(branch.fullName);
            setHiddenRefs(next);
          }}
        />
      </div>
    );
  };

  const shown = branches.filter((b) => matches(refLabel(b)));
  const remote = shown.filter((b) => b.type === 'remote');
  return (
    <nav className="sidebar" aria-label="Branches, tags and stashes">
      <div className="filter">
        <input type="text" placeholder="Filter" aria-label="Filter" value={filter} onChange={(e) => setFilter(e.target.value)} />
      </div>
      <div className="chips">
        <button className="chip" onClick={() => setHiddenRefs(new Set())}>All</button>
        <button className="chip" onClick={() => showOnly((b) => b.current)}>Current</button>
        {patterns.map((p) => (
          <button key={p.name} className="chip" title={p.glob} onClick={() => showOnly((b) => matchesGlob(refLabel(b), p.glob))}>
            {p.name}
          </button>
        ))}
      </div>
      <Section title="Local" count={shown.length - remote.length}>
        {shown.filter((b) => b.type === 'head').map(renderBranch)}
      </Section>
      <Section
        title="Remote"
        count={remote.length}
        action={
          <IconButton
            icon={showRemotes ? 'eye' : 'eyeOff'}
            label={showRemotes ? 'Hide Remote Branches' : 'Show Remote Branches'}
            onClick={toggleRemotes}
          />
        }
      >
        {showRemotes && remote.map(renderBranch)}
      </Section>
      <Section title="Tags" count={tags.length} startClosed>
        {tags
          .filter(({ ref }) => matches(ref.name))
          .map(({ ref, hash }) => (
            <div
              key={ref.fullName}
              className="side-item"
              title={ref.name}
              onClick={() => revealCommit(hash)}
              {...pressable(() => revealCommit(hash))}
              onContextMenu={(e) => showMenu(e, refMenu(ref))}
            >
              <Icon name="tag" size={12} />
              <span className="grow ellipsis">{ref.name}</span>
            </div>
          ))}
      </Section>
      <Section title="Stashes" count={stashes.length}>
        {stashes
          .filter((s) => matches(s.message))
          .map((stash) => {
            const row = rows.find((r) => r.hash === stash.hash);
            return (
              <div
                key={stash.hash}
                className="side-item"
                title={stash.message}
                onClick={() => revealCommit(stash.hash)}
                {...pressable(() => revealCommit(stash.hash))}
                onContextMenu={(e) => (row ? showMenu(e, rowMenu(row)) : e.preventDefault())}
              >
                <Icon name="stash" size={12} />
                <span className="grow ellipsis">{stash.message}</span>
              </div>
            );
          })}
      </Section>
    </nav>
  );
};

interface SectionProps {
  title: string;
  count: number;
  startClosed?: boolean;
  action?: React.ReactNode;
  children: React.ReactNode;
}

const Section: React.FC<SectionProps> = ({ title, count, startClosed, action, children }) => {
  const [isOpen, setOpen] = useState(!startClosed);
  return (
    <section>
      <div style={{ display: 'flex', alignItems: 'center', paddingRight: 6 }}>
        <button className={`section ${isOpen ? 'open' : ''}`} aria-expanded={isOpen} onClick={() => setOpen(!isOpen)}>
          <Icon name="right" size={12} />
          <span>{title}</span>
          <span className="muted">{count}</span>
        </button>
        {action}
      </div>
      {isOpen && children}
    </section>
  );
};
