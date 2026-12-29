import * as React from 'react';
import { useMemo, useRef, useState } from 'react';
import type { RebaseAction, RebaseCommit, RebaseStep } from '../../shared/messages';
import { groupSteps, hasOwnMessage, joinMessages, stepsError, type RebaseGroup } from '../../shared/rebase';
import { cancelRebase, moveRebaseStep, startRebase, updateRebase, updateRebaseStep } from '../controller';
import { Icon, IconButton } from '../icons';
import { useGraphStore } from '../store/graphStore';
import { formatFullDate } from '../utils/dateFormatter';
import { useRichText } from './RichText';

const actions: { action: RebaseAction; label: string; hint: string }[] = [
  { action: 'pick', label: 'Pick', hint: 'Keep the commit' },
  { action: 'reword', label: 'Reword', hint: 'Keep the commit, but change its message' },
  { action: 'squash', label: 'Squash', hint: 'Join with the commit above, and combine the messages' },
  { action: 'fixup', label: 'Fixup', hint: 'Join with the commit above, and forget this message' },
  { action: 'edit', label: 'Edit', hint: 'Stop here, so that you can change the commit' },
  { action: 'drop', label: 'Drop', hint: 'Remove the commit' },
];
const keys: Record<string, RebaseAction> = { p: 'pick', r: 'reword', s: 'squash', f: 'fixup', e: 'edit', d: 'drop' };

/** Edits the steps of an interactive rebase, in place of the graph. */
export const RebaseEditor: React.FC = () => {
  const { plan, steps, autostash, moveBranches } = useGraphStore((s) => s.rebase)!;
  const [dragged, setDragged] = useState<number | null>(null);
  const [dropTarget, setDropTarget] = useState<number | null>(null);
  const listRef = useRef<HTMLDivElement>(null);
  const commits = useMemo(() => new Map(plan.commits.map((c) => [c.hash, c])), [plan]);
  const groups = new Map(groupSteps(steps).map((g) => [g.leader, g]));
  const error = stepsError(steps, !!plan.base);

  const move = (from: number, to: number) => {
    if (to < 0 || to >= steps.length || to === from) return;
    moveRebaseStep(from, to);
    // The row keeps its key, but the browser may drop the focus while moving it.
    requestAnimationFrame(() => (listRef.current?.children[to] as HTMLElement | undefined)?.focus());
  };

  const onRowKeyDown = (e: React.KeyboardEvent, index: number) => {
    // Typing in a message or choosing from the list is not a shortcut.
    if (e.target !== e.currentTarget || e.ctrlKey || e.metaKey) return;
    if (e.key === 'ArrowUp' || e.key === 'ArrowDown') {
      e.preventDefault();
      const next = index + (e.key === 'ArrowUp' ? -1 : 1);
      if (e.altKey) move(index, next);
      else (listRef.current?.children[next] as HTMLElement | undefined)?.focus();
      return;
    }
    const action = keys[e.key.toLowerCase()];
    if (action && !e.altKey) {
      e.preventDefault();
      updateRebaseStep(steps[index].hash, { action });
    }
  };

  const kept = groups.size;
  const branchNames = plan.commits.flatMap((c) => c.branches);
  return (
    <section
      className="rebase"
      aria-label="Interactive rebase"
      onKeyDown={(e) => {
        if (e.key !== 'Escape' || e.target instanceof HTMLTextAreaElement) return;
        e.stopPropagation();
        cancelRebase();
      }}
    >
      <header>
        <h2>
          Rebase {plan.commits.length} commit{plan.commits.length === 1 ? '' : 's'} of {plan.branch ?? 'the detached HEAD'} onto {plan.name}
        </h2>
        <p className="muted">
          Oldest first. Drag to reorder, or use Alt+↑ and Alt+↓. The keys P, R, S, F, E and D choose what happens to a commit.
        </p>
      </header>
      <div ref={listRef} className="rebase-list">
        {steps.map((step, index) => {
          const isTarget = dropTarget === index && dragged !== null && dragged !== index;
          return (
            <div
              key={step.hash}
              className={`rebase-step action-${step.action} ${isTarget ? (dragged < index ? 'drop-below' : 'drop-above') : ''}`}
              tabIndex={0}
              onKeyDown={(e) => onRowKeyDown(e, index)}
              onDragOver={(e) => {
                if (dragged === null) return;
                e.preventDefault();
                setDropTarget(index);
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragged !== null) move(dragged, index);
                setDragged(null);
                setDropTarget(null);
              }}
            >
              <StepRow
                step={step}
                commit={commits.get(step.hash)!}
                onDrag={(isDragging) => {
                  setDragged(isDragging ? index : null);
                  setDropTarget(null);
                }}
                onUp={index > 0 ? () => move(index, index - 1) : undefined}
                onDown={index < steps.length - 1 ? () => move(index, index + 1) : undefined}
              />
              <Message step={step} group={groups.get(step)} commits={commits} />
            </div>
          );
        })}
      </div>
      <footer>
        {plan.changes > 0 && (
          <label className="check">
            <input type="checkbox" checked={autostash} onChange={(e) => updateRebase({ autostash: e.target.checked })} />
            Set uncommitted changes aside and restore them afterwards
          </label>
        )}
        {plan.canMoveBranches && (
          <label className="check">
            <input type="checkbox" checked={moveBranches} onChange={(e) => updateRebase({ moveBranches: e.target.checked })} />
            <span>
              Move other branches along
              <span className="hint">{branchNames.join(', ')}</span>
            </span>
          </label>
        )}
        {plan.pushed > 0 && (
          <div className="note warning">
            {plan.pushed} of these commits {plan.pushed === 1 ? 'is' : 'are'} already pushed. After changing {plan.pushed === 1 ? 'it' : 'them'} you will have to force push.
          </div>
        )}
        {error && (
          <div role="alert" className="note error">
            {error}
          </div>
        )}
        <div className="rebase-buttons">
          <span className="grow muted">
            {plan.commits.length} → {kept} commit{kept === 1 ? '' : 's'}
          </span>
          <button className="button" onClick={cancelRebase}>
            Cancel
          </button>
          <button className="button primary" disabled={!!error} onClick={startRebase}>
            Start Rebase
          </button>
        </div>
      </footer>
    </section>
  );
};

interface StepRowProps {
  step: RebaseStep;
  commit: RebaseCommit;
  onDrag: (isDragging: boolean) => void;
  onUp?: () => void;
  onDown?: () => void;
}

const StepRow: React.FC<StepRowProps> = ({ step, commit, onDrag, onUp, onDown }) => {
  const renderText = useRichText();
  return (
    <div className="rebase-row">
      <span
        className="handle"
        title="Drag to reorder"
        draggable
        onDragStart={(e) => {
          e.dataTransfer.effectAllowed = 'move';
          e.dataTransfer.setData('text/plain', commit.shortHash);
          onDrag(true);
        }}
        onDragEnd={() => onDrag(false)}
      >
        <Icon name="grip" size={14} />
      </span>
      <select
        className="input"
        aria-label={`Action for ${commit.shortHash}`}
        title={actions.find((a) => a.action === step.action)!.hint}
        value={step.action}
        onChange={(e) => updateRebaseStep(step.hash, { action: e.target.value as RebaseAction })}
      >
        {actions.map(({ action, label, hint }) => (
          <option key={action} value={action} title={hint}>
            {label}
          </option>
        ))}
      </select>
      <span className="link">{commit.shortHash}</span>
      <span className="subject grow ellipsis" title={commit.message}>
        {renderText(commit.message.split('\n')[0])}
      </span>
      {commit.branches.map((name) => (
        <span key={name} className="chip static">
          {name}
        </span>
      ))}
      <span className="muted ellipsis rebase-author" title={formatFullDate(commit.date)}>
        {commit.author}
      </span>
      <IconButton icon="up" label="Move Up (Alt+↑)" disabled={!onUp} onClick={onUp} />
      <IconButton icon="down" label="Move Down (Alt+↓)" disabled={!onDown} onClick={onDown} />
    </div>
  );
};

/** The message field, on the commit that will carry the message. */
const Message: React.FC<{ step: RebaseStep; group?: RebaseGroup; commits: Map<string, RebaseCommit> }> = ({ step, group, commits }) => {
  if (!group || !hasOwnMessage(group)) return null;
  const message = step.message ?? joinMessages(group, commits);
  return (
    <textarea
      className="input"
      aria-label={`New message for ${commits.get(step.hash)!.shortHash}`}
      rows={Math.min(8, Math.max(2, message.split('\n').length))}
      value={message}
      onChange={(e) => updateRebaseStep(step.hash, { message: e.target.value })}
    />
  );
};
