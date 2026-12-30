import { useEffect } from 'react';
import { clearSelection, closeReflog, goToVisited, post, refresh, scrollToCommit, selectAdjacent, selectRelative, selectStash } from '../controller';
import { useGraphStore } from '../store/graphStore';

/** Registers the graph's keyboard shortcuts. */
export function useShortcuts(focusSearch: () => void): void {
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (!handleKey(e, focusSearch)) return;
      // Otherwise VS Code would also run its own command for the same keys.
      e.preventDefault();
      e.stopPropagation();
    };
    document.addEventListener('keydown', onKeyDown);
    return () => document.removeEventListener('keydown', onKeyDown);
  }, [focusSearch]);
}

function handleKey(e: KeyboardEvent, focusSearch: () => void): boolean {
  const { selectedHash, comparison, tag, repoState, selection, dialog, rebase, reflog } = useGraphStore.getState();
  // These handle their own keys.
  if (dialog || rebase) return false;
  const ctrl = e.ctrlKey || e.metaKey;
  const { target } = e;
  const isWriting = target instanceof HTMLTextAreaElement;
  const isTyping =
    isWriting || target instanceof HTMLSelectElement || (target instanceof HTMLInputElement && target.type !== 'checkbox');

  if (ctrl && !e.altKey && !isWriting) {
    switch (e.key.toLowerCase()) {
      case 'f':
        focusSearch();
        return true;
      case 'g':
        post({ type: 'goToCommit', payload: {} });
        return true;
      case 'h':
        if (repoState?.status.head) scrollToCommit(repoState.status.head);
        return true;
      case 'r':
        refresh();
        return true;
      case 's':
        selectStash(e.shiftKey ? -1 : 1);
        return true;
    }
  }
  if (isTyping) return false;
  if (e.altKey && (e.key === 'ArrowLeft' || e.key === 'ArrowRight')) {
    goToVisited(e.key === 'ArrowLeft' ? -1 : 1);
    return true;
  }

  switch (e.key) {
    case 'Escape':
      if (selectedHash || comparison || tag) {
        const wasInDetails = !!document.activeElement?.closest('.details');
        clearSelection();
        if (wasInDetails) document.querySelector<HTMLElement>('.scroller')?.focus();
      }
      else if (reflog) closeReflog();
      else return false;
      return true;
    case 'ArrowUp':
    case 'ArrowDown':
      if (reflog || !selectedHash || comparison || selection.length > 1) return false;
      if (ctrl) selectRelative(e.key === 'ArrowUp' ? 'child' : 'parent', e.shiftKey);
      else selectAdjacent(e.key === 'ArrowUp' ? -1 : 1);
      return true;
    default:
      return false;
  }
}
