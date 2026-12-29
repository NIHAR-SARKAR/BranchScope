import * as React from 'react';

// Simple 16×16 line icons drawn for BranchScope.
const paths = {
  branch: 'M5 3.5v9M5 3.5a1.5 1.5 0 1 0-.01 0M5 12.5a1.5 1.5 0 1 0 .01 0M11 5.5a1.5 1.5 0 1 0-.01 0M11 5.5c0 3-6 2.5-6 5',
  commit: 'M8 10.5a2.5 2.5 0 1 0 0-5 2.5 2.5 0 0 0 0 5zM1.5 8h4M10.5 8h4',
  undo: 'M3 6h6.5a3.5 3.5 0 0 1 0 7H6M3 6l3-3M3 6l3 3',
  grip: 'M6 4h.01M10 4h.01M6 8h.01M10 8h.01M6 12h.01M10 12h.01',
  clock: 'M8 13.5a5.5 5.5 0 1 0 0-11 5.5 5.5 0 0 0 0 11zM8 5v3l2 1.5',
  tag: 'M2.5 2.5h5l6 6-5 5-6-6zM5.5 5.5h.01',
  stash: 'M2.5 5.5h11v7h-11zM4 3h8M6.5 8.5h3',
  fetch: 'M8 2.5v8M5 7.5l3 3 3-3M3 13.5h10',
  pull: 'M8 3v10M4.5 9.5L8 13l3.5-3.5',
  push: 'M8 13V3M4.5 6.5L8 3l3.5 3.5',
  refresh: 'M13 8a5 5 0 1 1-1.5-3.5M13 2.5v3h-3',
  search: 'M7 11.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM10.5 10.5l3 3',
  more: 'M3.5 8h.01M8 8h.01M12.5 8h.01',
  close: 'M4 4l8 8M12 4l-8 8',
  up: 'M4 10l4-4 4 4',
  down: 'M4 6l4 4 4-4',
  right: 'M6 4l4 4-4 4',
  left: 'M10 4L6 8l4 4',
  filter: 'M2.5 3.5h11L9.5 8.5v4l-3-1.5V8.5z',
  history: 'M2.8 6.5a5.5 5.5 0 1 1-.2 2.6M2.5 3.5v3h3M8 5v3l2 1.5',
  collapse: 'M8 1.5v4M5.8 3.5L8 5.7l2.2-2.2M8 14.5v-4M5.8 12.5L8 10.3l2.2 2.2M3 8h10',
  text: 'M3 3.5h10M3 6.5h7M3 9.5h10M3 12.5h5',
  file: 'M4 2.5h5l3 3v8H4zM9 2.5v3h3',
  folder: 'M2.5 4h4l1.5 1.5h5.5v7h-11z',
  tree: 'M3 3.5h4M5 3.5v9h3M5 8h3M9.5 8h3.5M9.5 12.5h3.5',
  list: 'M3 4h10M3 8h10M3 12h10',
  dockRight: 'M2.5 3h11v10h-11zM9.5 3v10',
  dockBottom: 'M2.5 3h11v10h-11zM2.5 9.5h11',
  sidebar: 'M2.5 3h11v10h-11zM6.5 3v10',
  check: 'M3 8.5l3.5 3.5L13 4.5',
  copy: 'M5.5 5.5h8v8h-8zM10.5 5.5v-3h-8v8h3',
  target: 'M8 12.5a4.5 4.5 0 1 0 0-9 4.5 4.5 0 0 0 0 9zM8 1.5v3M8 11.5v3M1.5 8h3M11.5 8h3',
  link: 'M9 3h4v4M13 3L7.5 8.5M11 9.5V13H3V5h3.5',
  eye: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM8 10a2 2 0 1 0 0-4 2 2 0 0 0 0 4z',
  eyeOff: 'M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8zM3 13L13 3',
};

export type IconName = keyof typeof paths;

export const Icon: React.FC<{ name: IconName; size?: number }> = ({ name, size = 16 }) => (
  <svg
    className="icon"
    width={size}
    height={size}
    viewBox="0 0 16 16"
    fill="none"
    stroke="currentColor"
    strokeWidth={name === 'more' || name === 'grip' ? 2 : 1.2}
    strokeLinecap="round"
    strokeLinejoin="round"
    aria-hidden
  >
    <path d={paths[name]} />
  </svg>
);

interface IconButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
  icon: IconName;
  label: string;
  active?: boolean;
}

export const IconButton: React.FC<IconButtonProps> = ({ icon, label, active, children, ...props }) => (
  <button
    type="button"
    {...props}
    className={`icon-button ${active ? 'active' : ''}`}
    title={label}
    aria-label={label}
    aria-pressed={active}
  >
    <Icon name={icon} />
    {children}
  </button>
);
