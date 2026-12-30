import { describe, it, expect } from 'vitest';
import { getBranchColor, hashString, textBackground } from '../webview/utils/colorManager';

describe('textBackground', () => {
  it('darkens bright colours only', () => {
    expect(textBackground('#202020')).toBe('rgb(32, 32, 32)');
    const [r, g, b] = textBackground('#ffff00').match(/\d+/g)!.map(Number);
    expect(r).toBeLessThan(140);
    expect([g, b]).toEqual([r, 0]);
  });
});

describe('color manager', () => {
  it('assigns consistent colors to the same branch', () => {
    const color1 = getBranchColor('feature/login');
    const color2 = getBranchColor('feature/login');
    expect(color1).toBe(color2);
  });

  it('assigns different colors to different branches', () => {
    const color1 = getBranchColor('main');
    const color2 = getBranchColor('feature/user-auth');
    expect(color1).not.toBe(color2);
  });

  it('hashes strings deterministically', () => {
    expect(hashString('same')).toBe(hashString('same'));
  });
});
