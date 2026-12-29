import { describe, expect, it } from 'vitest';
import { parseChangedFiles, parseGitLog, parseRefs, parseStatus } from '../git/parser';

describe('parser', () => {
  it('returns nothing for empty output', () => {
    expect(parseGitLog('', new Map())).toEqual([]);
    expect(parseRefs('').branches).toEqual([]);
    expect(parseChangedFiles('', '')).toEqual({ files: [], stats: { files: 0, insertions: 0, deletions: 0 } });
    expect(parseStatus('')).toEqual({ changes: 0, staged: 0, conflicts: 0 });
  });

  it('splits remote names that contain slashes', () => {
    const line = ['refs/remotes/team/fork/feature/x', 'abc', '', '', ' ', '', ''].join('\0');
    expect(parseRefs(line, ['team', 'team/fork']).branches[0]).toMatchObject({ remote: 'team/fork', name: 'feature/x' });
  });

  it('reads how far a branch has diverged', () => {
    const line = ['refs/heads/main', 'abc', '', '', '*', 'origin/main', '[ahead 2, behind 1]'].join('\0');
    expect(parseRefs(line).branches[0]).toMatchObject({ current: true, upstream: 'origin/main', ahead: 2, behind: 1 });
  });

  it('combines statuses with line counts, including renames and binary files', () => {
    const { files, stats } = parseChangedFiles(
      ['M', 'a.txt', 'R090', 'old.txt', 'new.txt', 'A', 'image.png', ''].join('\0'),
      ['3\t1\ta.txt', '2\t0\t', 'old.txt', 'new.txt', '-\t-\timage.png', ''].join('\0')
    );
    expect(files.map((f) => [f.status, f.oldPath, f.path, f.insertions, f.deletions])).toEqual([
      ['M', undefined, 'a.txt', 3, 1],
      ['R', 'old.txt', 'new.txt', 2, 0],
      ['A', undefined, 'image.png', 0, 0],
    ]);
    expect(stats).toEqual({ files: 3, insertions: 5, deletions: 1 });
  });

  it('counts changes, conflicts and renames once', () => {
    expect(parseStatus(['UU a', 'R  new', 'UU old name', '?? b', ''].join('\0'))).toEqual({ changes: 3, staged: 1, conflicts: 1 });
  });
});
