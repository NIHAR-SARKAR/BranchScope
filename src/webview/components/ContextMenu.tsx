import * as React from 'react';
import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { create } from 'zustand';
import { Icon } from '../icons';

export type MenuItem =
  | { label: string; action: () => void; checked?: boolean; danger?: boolean }
  /** Opens another menu in place of this one. */
  | { label: string; items: MenuItem[] }
  /** Returns to the menu this one was opened from. */
  | { label: string; back: MenuItem[] }
  | 'separator';

const useMenu = create<{ x: number; y: number; items: MenuItem[] | null }>(() => ({ x: 0, y: 0, items: null }));

/** Opens a menu at the pointer, or below the clicked button. */
export function showMenu(e: React.MouseEvent, items: MenuItem[]): void {
  e.preventDefault();
  e.stopPropagation();
  if (e.type === 'click') {
    const rect = e.currentTarget.getBoundingClientRect();
    useMenu.setState({ x: rect.left, y: rect.bottom + 4, items });
  } else {
    useMenu.setState({ x: e.clientX, y: e.clientY, items });
  }
}

const close = () => useMenu.setState({ items: null });

export const ContextMenu: React.FC = () => {
  const { x, y, items } = useMenu();
  const ref = useRef<HTMLDivElement>(null);
  const [position, setPosition] = useState({ left: x, top: y });

  // Keep the menu inside the window, and start keyboard navigation in it.
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    setPosition({
      left: Math.max(0, Math.min(x, window.innerWidth - el.offsetWidth - 4)),
      top: Math.max(0, Math.min(y, window.innerHeight - el.offsetHeight - 4)),
    });
    el.focus();
  }, [x, y, items]);

  useEffect(() => {
    window.addEventListener('blur', close);
    return () => window.removeEventListener('blur', close);
  }, []);

  if (!items) return null;

  const onKeyDown = (e: React.KeyboardEvent) => {
    // The graph has shortcuts for the same keys.
    e.stopPropagation();
    if (e.key === 'Escape') close();
    // An entry with more actions opens and closes with the arrow keys as well.
    const focused = document.activeElement as HTMLElement | null;
    if ((e.key === 'ArrowRight' && focused?.dataset.kind === 'more') || (e.key === 'ArrowLeft' && ref.current?.querySelector('[data-kind=back]'))) {
      (e.key === 'ArrowRight' ? focused! : ref.current!.querySelector<HTMLElement>('[data-kind=back]')!).click();
    }
    if (e.key !== 'ArrowDown' && e.key !== 'ArrowUp') return;
    e.preventDefault();
    const buttons = Array.from(ref.current!.querySelectorAll('button'));
    const current = buttons.indexOf(document.activeElement as HTMLButtonElement);
    const next = e.key === 'ArrowDown' ? current + 1 : Math.max(current, 0) - 1;
    buttons[(next + buttons.length) % buttons.length]?.focus();
  };

  return (
    <>
      <div
        className="backdrop"
        onClick={close}
        onContextMenu={(e) => {
          e.preventDefault();
          close();
        }}
      />
      <div ref={ref} className="menu" role="menu" tabIndex={-1} style={position} onKeyDown={onKeyDown}>
        {items.map((item, i) =>
          item === 'separator' ? (
            <div key={i} className="menu-separator" />
          ) : 'items' in item ? (
            <button
              key={i}
              type="button"
              role="menuitem"
              aria-haspopup
              data-kind="more"
              className="menu-item"
              onClick={() => useMenu.setState({ items: [{ back: items, label: item.label }, 'separator', ...item.items] })}
            >
              <span className="menu-check" />
              <span className="grow">{item.label}</span>
              <Icon name="right" size={12} />
            </button>
          ) : 'back' in item ? (
            <button key={i} type="button" role="menuitem" data-kind="back" className="menu-item" title="Back" onClick={() => useMenu.setState({ items: item.back })}>
              <span className="menu-check">
                <Icon name="left" size={12} />
              </span>
              <strong>{item.label}</strong>
            </button>
          ) : (
            <button
              key={i}
              type="button"
              role="menuitem"
              className={`menu-item ${item.danger ? 'danger' : ''}`}
              onClick={() => {
                close();
                item.action();
              }}
            >
              <span className="menu-check">{item.checked && <Icon name="check" size={14} />}</span>
              {item.label}
            </button>
          )
        )}
      </div>
    </>
  );
};
