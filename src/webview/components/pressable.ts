import type * as React from 'react';

/** Makes an element that reacts to clicks work with the keyboard and a screen reader as well. */
export const pressable = (action: () => void) => ({
  role: 'button',
  tabIndex: 0,
  onKeyDown: (e: React.KeyboardEvent) => {
    if (e.target !== e.currentTarget || (e.key !== 'Enter' && e.key !== ' ')) return;
    e.preventDefault();
    action();
  },
});
