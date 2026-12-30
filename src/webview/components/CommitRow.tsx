import * as React from 'react';
import { useState } from 'react';
import { UNCOMMITTED, type DateFormat, type GitCommit, type GitRef } from '../../shared/messages';
import { EXPAND_COMMITS, expandRun, post, selectCommit, selectRange, toggleSelected } from '../controller';
import { Icon } from '../icons';
import { useGraphStore } from '../store/graphStore';
import { formatDate, formatFullDate } from '../../shared/dates';
import { textBackground } from '../utils/colorManager';
import { Avatar } from './Avatar';
import { showMenu } from './ContextMenu';
import { refLabel, refMenu, rowMenu } from './menus';

export type BisectMark = 'good' | 'bad' | 'skipped';

interface CommitRowProps {
  row: GitCommit;
  index: number;
  top: number;
  height: number;
  color: string;
  gridTemplateColumns: string;
  showDate: boolean;
  showAuthor: boolean;
  showHash: boolean;
  dateFormat: DateFormat;
  dateType: 'author' | 'commit';
  currentBranch?: string;
  isDetachedHead: boolean;
  showRemotes: boolean;
  hiddenRefs: Set<string>;
  mark?: BisectMark;
  isSelected: boolean;
  /** Number of rows, or -1 while there are more to load. */
  rowCount: number;
  /** Extra class names for selection, muting and search. */
  state: string;
  renderText: (text: string) => React.ReactNode;
  onHover: (index: number, e: React.MouseEvent | null) => void;
}

export const rowId = (hash: string) => `row-${hash}`;

/** What a screen reader says about a row. */
function describe({ row, mark, dateFormat, dateType, currentBranch, hiddenRefs, showRemotes, isDetachedHead }: CommitRowProps): string {
  const date = dateType === 'commit' ? row.commitDate : row.date;
  const refs = row.refs
    .filter((r) => !hiddenRefs.has(r.fullName) && (showRemotes || r.type !== 'remote'))
    .map((r) => (r.type === 'tag' ? `tag ${r.name}` : `${r.type === 'head' && r.name === currentBranch ? 'current ' : ''}branch ${refLabel(r)}`));
  return [
    row.message,
    row.stash && 'stash',
    row.parents.length > 1 && !row.stash && 'merge',
    isDetachedHead && 'checked out',
    mark && `marked ${mark}`,
    ...refs,
    row.author,
    date && formatDate(date, dateFormat),
  ]
    .filter(Boolean)
    .join(', ');
}

export const CommitRow: React.FC<CommitRowProps> = React.memo((props) => {
  const { row } = props;
  const isCommit = !row.stash && !row.run && row.hash !== UNCOMMITTED;
  const date = props.dateType === 'commit' ? row.commitDate : row.date;

  const onClick = (e: React.MouseEvent) => {
    if (row.run) {
      expandRun(row);
      return;
    }
    const { selectedHash } = useGraphStore.getState();
    if (selectedHash && e.shiftKey) selectRange(row.hash);
    else if (selectedHash && (e.ctrlKey || e.metaKey)) toggleSelected(row.hash);
    else selectCommit(row.hash);
  };

  return (
    <div
      id={rowId(row.hash)}
      role="option"
      aria-selected={props.isSelected}
      aria-posinset={props.index + 1}
      aria-setsize={props.rowCount}
      aria-label={describe(props)}
      className={`row ${row.run ? 'run' : ''} ${props.state}`}
      style={{ top: props.top, height: props.height, gridTemplateColumns: props.gridTemplateColumns }}
      onClick={onClick}
      onMouseDown={(e) => e.shiftKey && e.preventDefault()}
      onDoubleClick={(e) => isCommit && !e.shiftKey && !e.ctrlKey && !e.metaKey && post({ type: 'checkoutCommit', payload: { hash: row.hash } })}
      onContextMenu={(e) => showMenu(e, rowMenu(row))}
    >
      <div
        style={{ height: '100%' }}
        onMouseEnter={(e) => props.onHover(props.index, e)}
        onMouseLeave={() => props.onHover(props.index, null)}
      />
      <div className="description">
        {props.isDetachedHead && (
          <span className="ref" style={{ background: textBackground('#6e7681') }}>
            <span className="ref-part">HEAD</span>
          </span>
        )}
        {row.stash && <Icon name="stash" size={14} />}
        {props.mark && <span className={`mark mark-${props.mark}`}>{props.mark}</span>}
        <RefLabels {...props} refs={row.refs} />
        <span className="message ellipsis" title={row.run ? `Click to show ${row.run.length > EXPAND_COMMITS ? `the first ${EXPAND_COMMITS}` : 'them'}` : row.message}>
          {props.renderText(row.message)}
        </span>
      </div>
      {props.showDate && (
        <div className="cell ellipsis" title={date && formatFullDate(date)}>
          {date && formatDate(date, props.dateFormat)}
        </div>
      )}
      {props.showAuthor && (
        <div className="cell author" title={row.author && `${row.author} <${row.email}>`}>
          {row.author && <Avatar name={row.author} email={row.email} />}
          <span className="ellipsis">{row.author}</span>
        </div>
      )}
      {props.showHash && <div className="cell hash ellipsis">{isCommit && row.shortHash}</div>}
    </div>
  );
});

type RefLabelsProps = Pick<CommitRowProps, 'color' | 'currentBranch' | 'hiddenRefs' | 'showRemotes'> & { refs: GitRef[] };

const RefLabels: React.FC<RefLabelsProps> = ({ refs, color, currentBranch, hiddenRefs, showRemotes }) => {
  const visible = refs.filter((r) => !hiddenRefs.has(r.fullName) && (showRemotes || r.type !== 'remote'));
  const heads = visible.filter((r) => r.type === 'head');
  const remotes = visible.filter((r) => r.type === 'remote');
  // A remote branch next to the local one of the same name becomes part of its label.
  const groups = [
    ...heads.map((head) => [head, ...remotes.filter((r) => r.name === head.name)]),
    ...remotes.filter((r) => !heads.some((h) => h.name === r.name)).map((r) => [r]),
  ];
  return (
    <>
      {groups.map((group) => (
        <BranchLabel
          key={group[0].fullName}
          group={group}
          color={color}
          isCurrent={group[0].type === 'head' && group[0].name === currentBranch}
        />
      ))}
      {visible
        .filter((r) => r.type === 'tag')
        .map((tag) => (
          <span
            key={tag.fullName}
            className="ref tag"
            title={`Tag ${tag.name}`}
            onClick={(e) => {
              e.stopPropagation();
              post({ type: 'showTag', payload: { name: tag.name } });
            }}
            onContextMenu={(e) => showMenu(e, refMenu(tag))}
          >
            <span className="ref-part">
              <Icon name="tag" size={11} />
              <span className="ellipsis">{tag.name}</span>
            </span>
          </span>
        ))}
    </>
  );
};

/** Branch label being dragged; browsers hide the drag data until it is dropped. */
let dragged: GitRef | null = null;

const BranchLabel: React.FC<{ group: GitRef[]; color: string; isCurrent: boolean }> = ({ group, color, isCurrent }) => {
  const [isDropTarget, setDropTarget] = useState(false);
  const [main] = group;
  const canDrop = () => dragged !== null && dragged.fullName !== main.fullName;
  return (
    <span
      className={`ref ${isCurrent ? 'current' : ''} ${isDropTarget ? 'drop-target' : ''}`}
      style={{ background: textBackground(color) }}
      title={`${refLabel(main)}${isCurrent ? ' (checked out)' : ''}\nDrag onto another branch to merge or rebase`}
      draggable
      onDragStart={(e) => {
        dragged = main;
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', refLabel(main));
      }}
      onDragEnd={() => (dragged = null)}
      onDragOver={(e) => {
        if (!canDrop()) return;
        e.preventDefault();
        setDropTarget(true);
      }}
      onDragLeave={() => setDropTarget(false)}
      onDrop={(e) => {
        e.preventDefault();
        setDropTarget(false);
        if (dragged && canDrop()) post({ type: 'combineBranches', payload: { source: dragged, target: main } });
      }}
    >
      {group.map((ref, i) => (
        <span
          key={ref.fullName}
          className="ref-part"
          onContextMenu={(e) => showMenu(e, refMenu(ref))}
          onDoubleClick={(e) => {
            e.stopPropagation();
            if (!isCurrent) post({ type: 'checkoutBranch', payload: { ref } });
          }}
        >
          {i === 0 && <Icon name="branch" size={11} />}
          <span className="ellipsis">{i === 0 ? refLabel(ref) : ref.remote}</span>
        </span>
      ))}
    </span>
  );
};
