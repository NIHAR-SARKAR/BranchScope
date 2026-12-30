import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { defaultOpenSections, type Dashboard } from '../shared/dashboard';
import { countByDay, describeMessage, readDashboard, shortAge } from '../views/dashboardData';
import { DashboardView } from '../webview/sidebar/DashboardView';
import { TestRepo } from './testRepo';

const settings = { dateFormat: 'relative', dateType: 'author' } as const;
const render = (data: Dashboard, open = defaultOpenSections) => renderToStaticMarkup(createElement(DashboardView, { data, open, send: () => undefined }));

describe('side bar data', () => {
  it('labels commits by the prefix of their message', () => {
    expect(describeMessage('feat(legend): make the gap', false)).toEqual({ type: 'feat', title: 'legend: make the gap' });
    expect(describeMessage('Fix!: a crash', false)).toEqual({ type: 'fix', title: 'a crash' });
    expect(describeMessage('fix typo', false)).toEqual({ type: 'other', title: 'fix typo' });
    expect(describeMessage("Merge branch 'x'", true)).toEqual({ type: 'merge', title: "'x'" });
  });

  it('shortens relative times only', () => {
    expect(['just now', '21 hours ago', '2 months ago', '5 minutes ago', '2026-01-02 10:00'].map(shortAge)).toEqual(['now', '21h', '2mo', '5m', '2026-01-02 10:00']);
  });

  it('counts commits per day, ending today', () => {
    const now = new Date(2026, 0, 10, 12);
    const at = (day: number) => new Date(2026, 0, day, 1).toISOString();
    expect(countByDay([at(10), at(10), at(8), at(1)], 3, now)).toEqual([1, 0, 2]);
  });

  it('describes a branch, its changes and its distance from the main branch', async () => {
    const repo = new TestRepo();
    try {
      expect(await readDashboard(repo.client, settings)).toMatchObject({ title: 'main', commits: [], branches: [], changes: 0, map: undefined });
      repo.commit('a', '1', 'base');
      repo.git('checkout', '-q', '-b', 'topic');
      repo.commit('b', '1', 'feat: one');
      repo.git('checkout', '-q', 'main');
      repo.commit('c', '1', 'on main');
      repo.git('checkout', '-q', 'topic');
      repo.write('b', '2\n');
      repo.git('stash');
      repo.write('b', '3\n');
      repo.write('new', 'x');

      const data = await readDashboard(repo.client, settings);
      expect(data).toMatchObject({
        title: 'topic',
        hasRemote: false,
        changes: 2,
        map: { base: 'main', isUpstream: false, ahead: 1, behind: 1 },
      });
      expect(data.files.map((f) => [f.path, f.status, f.staged])).toEqual([['b', 'M', false], ['new', 'U', false]]);
      expect(data.commits.map((c) => [c.type, c.title])).toEqual([['feat', 'one'], ['other', 'base']]);
      expect(data.branches.map((b) => [b.name, b.current, b.merged]).sort()).toEqual([['main', false, false], ['topic', true, true]]);
      expect(data.stashes).toHaveLength(1);
      expect(data.activity[data.activity.length - 1]).toBe(2);
    } finally {
      repo.dispose();
    }
  });
});

describe('side bar panel', () => {
  const data: Dashboard = {
    repository: 'r',
    title: 'topic',
    isDetached: false,
    subtitle: 'not on a remote yet',
    hasRemote: true,
    ahead: 0,
    behind: 0,
    map: { base: 'main', isUpstream: false, ahead: 4, behind: 1 },
    changes: 30,
    files: Array.from({ length: 30 }, (_, i) => ({ path: `src/f${i}.ts`, status: 'M', staged: false, insertions: 1, deletions: 0 })),
    commits: [],
    hasOlder: false,
    incoming: [],
    activity: [0, 1],
    branches: [],
    stashes: [],
  };

  it('offers the graph first', () => {
    const html = render(data);
    expect(html.indexOf('Open Commit Graph')).toBeLessThan(html.indexOf('class="card"'));
  });

  it('opens only the first two sections at the start', () => {
    const html = render(data);
    expect([...html.matchAll(/<details class="section (\w+)"( open="")?/g)].map((m) => [m[1], !!m[2]])).toEqual([
      ['changes', true],
      ['commits', true],
      ['activity', false],
      ['branches', false],
    ]);
  });

  it('keeps Commit and Stash outside the scrolling list of files', () => {
    const changes = render(data).split('class="section commits"')[0];
    expect(changes.indexOf('src/f29.ts')).toBeLessThan(changes.indexOf('>Stash<'));
    expect(changes).toMatch(/<\/button><\/div><div class="buttons"><button class="primary">Commit/);
    expect(changes).toContain('Publish branch');
    expect(changes).toContain('main: 1 newer');
  });
});
