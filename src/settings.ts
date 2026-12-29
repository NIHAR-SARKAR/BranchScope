import * as vscode from 'vscode';
import type { LogOptions } from './git/gitReader';
import type { GraphSettings } from './shared/messages';

const config = () => vscode.workspace.getConfiguration('branchscope');

const clamp = (value: number, min: number, max: number) => Math.min(max, Math.max(min, value));

export function readGraphSettings(): GraphSettings {
  const c = config();
  return {
    showRemoteBranches: c.get('defaultShowRemoteBranches', true),
    showTags: c.get('showTags', true),
    showStashes: c.get('showStashes', true),
    showUncommittedChanges: c.get('showUncommittedChanges', true),
    showCurrentBranchOnly: c.get('showCurrentBranchOnly', false),
    dateFormat: c.get('dateFormat', 'relative'),
    dateType: c.get('dateType', 'author'),
    graphStyle: c.get('graphStyle', 'bezier'),
    graphColors: c.get<string[]>('graphColors', []).filter((color) => /^#[0-9a-f]{6}$/i.test(color)),
    commitLimit: clamp(Math.floor(c.get('commitLimit', 500)), 50, 5000),
    loadMoreAutomatically: c.get('loadMoreAutomatically', true),
    zoomLevel: clamp(c.get('zoomLevel', 1), 0.5, 2),
    scrollToHead: c.get('scrollToHead', false),
    muteMergeCommits: c.get('muteMergeCommits', true),
    muteUnreachableCommits: c.get('muteUnreachableCommits', false),
    renderMarkdown: c.get('renderMarkdown', true),
    renderEmoji: c.get('renderEmoji', true),
    alwaysSignOff: vscode.workspace.getConfiguration('git').get('alwaysSignOff', false),
    issueLinks: c.get('issueLinks', []),
    branchPatterns: c.get('branchPatterns', []),
  };
}

export function readLogOptions(): LogOptions {
  const c = config();
  return {
    order: c.get('commitOrder', 'topo'),
    firstParent: c.get('onlyFollowFirstParent', false),
    useMailmap: c.get('useMailmap', true),
    showTags: c.get('showTags', true),
    includeReflogs: c.get('includeReflogs', false),
  };
}

const HISTORY_SETTINGS = ['commitOrder', 'onlyFollowFirstParent', 'useMailmap', 'showTags', 'includeReflogs'];

/** Whether a configuration change requires reading the history again. */
export function affectsHistory(e: vscode.ConfigurationChangeEvent): boolean {
  return HISTORY_SETTINGS.some((name) => e.affectsConfiguration(`branchscope.${name}`));
}

/** The Git executable chosen in VS Code's own `git.path` setting. */
export function configuredGitPaths(): string[] {
  const value = vscode.workspace.getConfiguration('git').get<string | string[] | null>('path');
  return (Array.isArray(value) ? value : [value]).filter((p): p is string => !!p);
}
