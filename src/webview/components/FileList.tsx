import * as React from 'react';
import { useMemo, useState } from 'react';
import { UNCOMMITTED, type ChangedFile, type DiffStats } from '../../shared/messages';
import { post, reviewKey, showHistoryOf, updateUi } from '../controller';
import { Icon, IconButton } from '../icons';
import { useGraphStore } from '../store/graphStore';
import { buildFileTree, type FolderNode } from '../utils/fileTree';
import { showMenu, type MenuItem } from './ContextMenu';
import { folderMenu } from './menus';
import { pressable } from './pressable';

interface FileListProps {
  from?: string;
  /** Start of the text with all changes. A commit has none, so that its message is included. */
  patchFrom?: string;
  to: string;
  stats: DiffStats;
  files: ChangedFile[];
}

const statusNames: Record<ChangedFile['status'], string> = {
  A: 'Added',
  M: 'Modified',
  D: 'Deleted',
  R: 'Renamed',
  C: 'Copied',
  T: 'Type changed',
  U: 'Untracked',
};

/** The changed files of a commit or comparison, with code review progress. */
export const FileList: React.FC<FileListProps> = ({ from, patchFrom, to, stats, files }) => {
  const fileView = useGraphStore((s) => s.ui.fileView);
  const review = useGraphStore((s) => s.review);
  const [collapsed, setCollapsed] = useState<Set<string>>(new Set());
  const tree = useMemo(() => buildFileTree(files), [files]);
  const key = reviewKey();

  const setReviewed = (file: ChangedFile, reviewed: boolean) => {
    if (review) post({ type: 'setReviewed', payload: { key: review.key, path: file.path, reviewed } });
  };

  const open = (file: ChangedFile) => {
    post({ type: 'openFileDiff', payload: { from, to, file } });
    if (review?.remaining.has(file.path)) setReviewed(file, true);
  };

  const fileMenu = (file: ChangedFile): MenuItem[] => {
    const hash = file.revision ?? to;
    const restore = (side: 'before' | 'after') => () => post({ type: 'restoreFile', payload: { from, to, file, side } });
    const isInCommit = to !== UNCOMMITTED && file.status !== 'D';
    return [
      { label: 'View Changes', action: () => open(file) },
      ...(isInCommit
        ? [
            { label: 'View File at This Revision', action: () => post({ type: 'openFileAtRevision', payload: { hash, path: file.path } }) },
            { label: 'Compare with Working File', action: () => post({ type: 'compareWithWorkingFile', payload: { hash, path: file.path } }) },
          ]
        : []),
      { label: 'Open File', action: () => post({ type: 'openFile', payload: { path: file.path } }) },
      'separator',
      ...(isInCommit || (to === UNCOMMITTED && file.status !== 'D' && file.status !== 'U')
        ? [{ label: 'Blame', action: () => post({ type: 'blame', payload: { hash, path: file.path } }) }]
        : []),
      { label: 'File History', action: () => showHistoryOf(file.path) },
      ...(to === UNCOMMITTED
        ? []
        : [
            { label: `Restore to ${to.slice(0, 7)}`, action: restore('after') },
            { label: from ? `Restore to Before (${from.slice(0, 7)})` : 'Remove, as Before', action: restore('before') },
          ]),
      ...(isInCommit ? [{ label: 'Save As…', action: () => post({ type: 'saveFileAs', payload: { hash, path: file.path } }) }] : []),
      ...(review
        ? [
            'separator' as const,
            review.remaining.has(file.path)
              ? { label: 'Mark as Reviewed', action: () => setReviewed(file, true) }
              : { label: 'Mark as Not Reviewed', action: () => setReviewed(file, false) },
          ]
        : []),
      'separator',
      { label: 'Copy Path', action: () => post({ type: 'copyText', payload: { text: file.path } }) },
    ];
  };

  const renderFile = (file: ChangedFile, depth: number) => {
    const name = fileView === 'tree' ? file.path.split('/').pop() : file.path;
    const reviewState = review ? (review.remaining.has(file.path) ? 'unreviewed' : 'reviewed') : '';
    return (
      <div
        key={`file:${file.path}`}
        className={`file ${reviewState}`}
        style={{ paddingLeft: depth * 14 + 4 }}
        title={`${statusNames[file.status]}: ${file.oldPath ? `${file.oldPath} → ` : ''}${file.path}`}
        onClick={() => open(file)}
        {...pressable(() => open(file))}
        onContextMenu={(e) => showMenu(e, fileMenu(file))}
      >
        <span className={`status status-${file.status}`}>{file.status}</span>
        <span className="file-name grow ellipsis">{name}</span>
        {reviewState === 'reviewed' && <Icon name="check" size={13} />}
        {!!file.insertions && <span className="added">+{file.insertions}</span>}
        {!!file.deletions && <span className="deleted">−{file.deletions}</span>}
      </div>
    );
  };

  const renderFolder = (folder: FolderNode, depth: number): React.ReactNode => {
    const isOpen = !collapsed.has(folder.path);
    const toggle = () => {
      const next = new Set(collapsed);
      if (!next.delete(folder.path)) next.add(folder.path);
      setCollapsed(next);
    };
    return (
      <React.Fragment key={`folder:${folder.path}`}>
        <div
          className="folder"
          style={{ paddingLeft: depth * 14 + 4 }}
          onClick={toggle}
          {...pressable(toggle)}
          aria-expanded={isOpen}
          onContextMenu={(e) => showMenu(e, folderMenu(folder.path))}
        >
          <Icon name={isOpen ? 'down' : 'right'} size={12} />
          <span className="ellipsis muted">{folder.name}</span>
        </div>
        {isOpen && renderContents(folder, depth + 1)}
      </React.Fragment>
    );
  };

  const renderContents = (folder: FolderNode, depth: number) => (
    <>
      {folder.folders.map((f) => renderFolder(f, depth))}
      {folder.files.map((f) => renderFile(f, depth))}
    </>
  );

  const reviewedCount = review ? files.filter((f) => !review.remaining.has(f.path)).length : 0;
  return (
    <section>
      <div className="files-header">
        <span className="grow">
          {stats.files} file{stats.files === 1 ? '' : 's'} <span className="added">+{stats.insertions}</span>{' '}
          <span className="deleted">−{stats.deletions}</span>
        </span>
        {key && files.length > 0 && !review && (
          <button
            className="chip"
            title="Keep track of the files you have looked at"
            onClick={() => post({ type: 'startReview', payload: { key, files: files.map((f) => f.path) } })}
          >
            Start Review
          </button>
        )}
        {review && (
          <button className="chip" onClick={() => post({ type: 'endReview', payload: { key: review.key } })}>
            End Review
          </button>
        )}
        <IconButton icon="text" label="View All Changes as Text" onClick={() => post({ type: 'openPatch', payload: { from: patchFrom, to } })} />
        <IconButton
          icon={fileView === 'tree' ? 'list' : 'tree'}
          label={fileView === 'tree' ? 'View as List' : 'View as Tree'}
          onClick={() => updateUi({ fileView: fileView === 'tree' ? 'list' : 'tree' })}
        />
      </div>
      {review && (
        <div className="bar" title={`${reviewedCount} of ${files.length} files reviewed`}>
          <div style={{ width: `${(reviewedCount / Math.max(1, files.length)) * 100}%` }} />
        </div>
      )}
      {fileView === 'tree' ? renderContents(tree, 0) : files.map((f) => renderFile(f, 0))}
    </section>
  );
};
