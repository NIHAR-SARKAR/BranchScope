import * as React from 'react';
import { getBranchColor, textBackground } from '../utils/colorManager';

/** Initials on a colour that is the same for all commits of a person. Nothing is loaded from the internet. */
export const Avatar: React.FC<{ name: string; email: string; large?: boolean }> = ({ name, email, large }) => {
  const words = name.trim().split(/\s+/);
  const initials = [words[0], words.length > 1 ? words[words.length - 1] : ''].map((w) => [...w][0] ?? '').join('');
  return (
    <span className={`avatar ${large ? 'large' : ''}`} style={{ background: textBackground(getBranchColor(email || name)) }} aria-hidden>
      {initials.toUpperCase()}
    </span>
  );
};
