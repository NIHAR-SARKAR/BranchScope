import * as vscode from 'vscode';
import { fetchArgs, formatCommand, pullArgs, pushArgs, type FetchOptions, type PullOptions, type PushTarget } from '../git/commands';
import { GitError } from '../git/run';
import { buildPullRequestUrl } from '../git/remoteUrl';
import type { DialogValues, GitBranch, GitRef } from '../shared/messages';
import { confirm, nameOf, refNameError, type Runner } from './runner';

const ALL_REMOTES = '';

const asOptions = (names: string[]) => names.map((name) => ({ value: name, label: name }));

function askUrl(value = ''): Thenable<string | undefined> {
  return vscode.window.showInputBox({
    prompt: 'URL of the remote',
    value,
    validateInput: (v) => (!v.trim() || v.startsWith('-') ? 'Enter a URL or path.' : undefined),
  });
}

/** Splits `origin/feature/x`. Remote names may contain slashes, so the longest match wins. */
export function splitUpstream(upstream: string | undefined, remotes: string[]): { remote: string; name: string } | undefined {
  const remote = remotes.filter((r) => upstream?.startsWith(`${r}/`)).sort((a, b) => b.length - a.length)[0];
  return remote ? { remote, name: upstream!.slice(remote.length + 1) } : undefined;
}

export class RemoteOperations {
  constructor(private readonly runner: Runner) {}

  private get git() {
    return this.runner.git;
  }

  private async getBranch(name?: string): Promise<GitBranch | undefined> {
    const { branches } = await this.git.getRefs();
    return branches.find((b) => (name ? b.type === 'head' && b.name === name : b.current));
  }

  /** Returns undefined, after saying so, when there are none. */
  private async getRemotes(): Promise<string[] | undefined> {
    const remotes = await this.git.getRemotes();
    if (remotes.length) return remotes;
    void vscode.window.showWarningMessage('BranchScope: This repository has no remote.');
    return undefined;
  }

  /** Asks only when there is a choice. */
  async choose(placeHolder: string): Promise<string | undefined> {
    const remotes = await this.getRemotes();
    return remotes && remotes.length > 1 ? vscode.window.showQuickPick(remotes, { placeHolder }) : remotes?.[0];
  }

  // ---- Fetch ----

  private fetchDefaults(): FetchOptions {
    const config = vscode.workspace.getConfiguration('branchscope');
    return { prune: config.get('fetchPrune', false), pruneTags: config.get('fetchPruneTags', false) };
  }

  async fetch(options = this.fetchDefaults()): Promise<void> {
    await this.runner.run('Fetching', (signal) => this.git.fetch(options, signal), true);
  }

  async fetchWithOptions(): Promise<void> {
    const remotes = await this.getRemotes();
    if (!remotes) return;
    const defaults = this.fetchDefaults();
    const optionsOf = (v: DialogValues): FetchOptions => ({
      remote: (v.remote as string) || undefined,
      prune: !!v.prune,
      pruneTags: !!v.pruneTags,
      tags: !!v.tags,
    });
    const values = await this.runner.host.ask({
      title: 'Fetch',
      action: 'Fetch',
      fields: [
        { kind: 'select', name: 'remote', label: 'From', value: ALL_REMOTES, options: [{ value: ALL_REMOTES, label: 'All remotes' }, ...asOptions(remotes)] },
        { kind: 'check', name: 'tags', label: 'Fetch all tags', value: false, hint: 'Also those that are not on a fetched branch' },
        { kind: 'check', name: 'prune', label: 'Remove remote branches that were deleted there', value: !!defaults.prune },
        { kind: 'check', name: 'pruneTags', label: 'Remove local tags that are not on the remote', value: !!defaults.pruneTags },
      ],
      check: (v) => ({
        command: formatCommand(fetchArgs(optionsOf(v))),
        warning: v.pruneTags ? 'Tags you have not pushed will be deleted.' : undefined,
      }),
    });
    if (values) await this.fetch(optionsOf(values));
  }

  async fetchIntoLocal(ref: GitRef): Promise<void> {
    const choice = await vscode.window.showQuickPick(
      [
        { label: 'Fast-forward only', description: 'keeps local commits', force: false },
        { label: 'Overwrite', description: 'makes the local branch identical to the remote one', force: true },
      ],
      { placeHolder: `Fetch "${nameOf(ref)}" into local branch "${ref.name}"` }
    );
    if (!choice) return;
    if (choice.force && !(await confirm(`Overwrite local branch "${ref.name}"?`, 'Commits that are only on the local branch may be lost.', 'Overwrite'))) return;
    await this.runner.run(`Fetching ${nameOf(ref)}`, (signal) => this.git.fetchIntoLocal(ref, choice.force, signal), true);
  }

  // ---- Pull ----

  /** Pulls the upstream branch. Asks how when both sides have commits and Git is not configured for that. */
  async pull(): Promise<void> {
    let needsDecision = false;
    await this.runner.run(
      'Pulling',
      async (signal) => {
        try {
          await this.git.pull(undefined, signal);
        } catch (err) {
          needsDecision = err instanceof GitError && /divergent branches|no tracking information/.test(err.stderr);
          if (!needsDecision) throw err;
        }
      },
      true
    );
    if (needsDecision) await this.pullWithOptions();
  }

  async pullWithOptions(ref?: GitRef): Promise<void> {
    const remotes = await this.getRemotes();
    if (!remotes) return;
    const { branches } = await this.git.getRefs();
    const current = branches.find((b) => b.current);
    const from = ref ? { remote: ref.remote ?? '', name: ref.name } : splitUpstream(current?.upstream, remotes);
    const optionsOf = (v: DialogValues): PullOptions => ({
      from: { remote: v.remote as string, name: v.branch as string },
      mode: v.mode as PullOptions['mode'],
    });
    const values = await this.runner.host.ask({
      title: `Pull into ${await this.runner.currentName()}`,
      action: 'Pull',
      fields: [
        { kind: 'select', name: 'remote', label: 'Remote', value: from?.remote ?? remotes[0], options: asOptions(remotes) },
        { kind: 'text', name: 'branch', label: 'Branch', value: from?.name ?? current?.name ?? '' },
        {
          kind: 'radio',
          name: 'mode',
          label: 'When both sides have new commits',
          value: 'merge',
          options: [
            { value: 'merge', label: 'Merge', hint: 'Joins them with a merge commit' },
            { value: 'rebase', label: 'Rebase', hint: 'Puts your commits on top, which rewrites them' },
            { value: 'ff-only', label: 'Stop' },
          ],
        },
      ],
      check: (v) => {
        const error = refNameError(v.branch as string);
        return error === undefined ? { command: formatCommand(pullArgs(optionsOf(v))) } : { error };
      },
    });
    if (values) await this.runner.run('Pulling', (signal) => this.git.pull(optionsOf(values), signal), true);
  }

  // ---- Push ----

  /** Pushes to the upstream branch, or asks where to publish the branch. */
  async push(): Promise<void> {
    const branch = await this.getBranch();
    if (!branch) {
      void vscode.window.showWarningMessage('BranchScope: Check out a branch before pushing.');
      return;
    }
    const upstream = splitUpstream(branch.upstream, await this.git.getRemotes());
    if (upstream) await this.pushTo({ remote: upstream.remote, branch: branch.name, remoteBranch: upstream.name });
    else await this.pushWithOptions(branch.name);
  }

  private pushTo(target: PushTarget): Promise<boolean> {
    return this.runner.run(`Pushing ${target.branch}`, (signal) => this.git.push(target, signal), true);
  }

  async pushWithOptions(name: string): Promise<void> {
    const [branch, remotes] = await Promise.all([this.getBranch(name), this.getRemotes()]);
    if (!branch || !remotes) return;
    const upstream = splitUpstream(branch.upstream, remotes);
    const targetOf = (v: DialogValues): PushTarget => ({
      remote: v.remote as string,
      branch: name,
      remoteBranch: v.remoteBranch as string,
      tags: !!v.tags,
      setUpstream: !!v.setUpstream,
      force: !!v.force,
    });
    const values = await this.runner.host.ask({
      title: `Push "${name}"`,
      action: 'Push',
      fields: [
        { kind: 'select', name: 'remote', label: 'Remote', value: upstream?.remote ?? (remotes.includes('origin') ? 'origin' : remotes[0]), options: asOptions(remotes) },
        { kind: 'text', name: 'remoteBranch', label: 'Branch on the remote', value: upstream?.name ?? name },
        { kind: 'check', name: 'setUpstream', label: 'Set as upstream', value: !upstream, hint: 'Pull and push will use this branch from now on' },
        { kind: 'check', name: 'tags', label: 'Push all tags', value: false },
        { kind: 'check', name: 'force', label: 'Force', value: false, hint: 'Replaces the remote branch, but stops if others have pushed since your last fetch' },
      ],
      check: (v) => {
        const error = refNameError(v.remoteBranch as string);
        if (error !== undefined) return { error };
        return {
          command: formatCommand(pushArgs(targetOf(v))),
          warning: v.force ? 'Commits that are only on the remote branch will be removed from it.' : undefined,
        };
      },
    });
    if (values) await this.pushTo(targetOf(values));
  }

  async pushTag(name: string): Promise<void> {
    const remote = await this.choose(`Remote to push tag "${name}" to`);
    if (remote) await this.runner.run(`Pushing tag ${name}`, (signal) => this.git.pushTag(remote, name, signal), true);
  }

  async deleteBranch(ref: GitRef): Promise<void> {
    if (await confirm(`Delete "${ref.name}" on ${ref.remote}?`, 'The branch is deleted for everyone who uses this remote.', 'Delete Remote Branch')) {
      await this.runner.run(`Deleting ${nameOf(ref)}`, (signal) => this.git.deleteOnRemote(ref.remote!, `refs/heads/${ref.name}`, signal), true);
    }
  }

  async createPullRequest(name: string): Promise<void> {
    const branch = await this.getBranch(name);
    const remote = splitUpstream(branch?.upstream, await this.git.getRemotes())?.remote ?? (await this.choose('Remote to open the pull request on'));
    if (!remote) return;
    const template = vscode.workspace.getConfiguration('branchscope').get('pullRequestUrl', '');
    const url = buildPullRequestUrl((await this.git.getRemoteUrl(remote)) ?? '', name, template);
    if (!url || !/^https?:\/\//i.test(url)) {
      void vscode.window.showWarningMessage('BranchScope: This remote has no web page for pull requests.');
      return;
    }
    if (!branch?.upstream) {
      const push = 'Push and Continue';
      const choice = await vscode.window.showWarningMessage(
        `"${name}" is not on ${remote} yet.`,
        { modal: true, detail: 'A pull request needs the branch on the remote.' },
        push
      );
      if (choice !== push) return;
      if (!(await this.pushTo({ remote, branch: name, setUpstream: true }))) return;
    }
    await vscode.env.openExternal(vscode.Uri.parse(url));
  }

  // ---- Remotes ----

  async manage(): Promise<void> {
    const add = '$(add) Add remote…';
    const names = await this.git.getRemotes();
    const picked = await vscode.window.showQuickPick([...names, add], { placeHolder: 'Remotes' });
    if (!picked) return;
    if (picked === add) {
      const name = await this.runner.askName('Add Remote', 'Name', 'Continue', names.length ? '' : 'origin');
      const url = name && (await askUrl());
      if (name && url) await this.runner.run(`Adding ${name}`, () => this.git.addRemote(name, url));
      return;
    }
    const action = await vscode.window.showQuickPick(['Change URL', 'Rename', 'Prune deleted branches', 'Remove'], { placeHolder: picked });
    if (action === 'Change URL') {
      const url = await askUrl(await this.git.getRemoteUrl(picked));
      if (url) await this.runner.run(`Updating ${picked}`, () => this.git.setRemoteUrl(picked, url));
    } else if (action === 'Rename') {
      const name = await this.runner.askName(`Rename "${picked}"`, 'New name', 'Rename', picked);
      if (name && name !== picked) await this.runner.run(`Renaming ${picked}`, () => this.git.renameRemote(picked, name));
    } else if (action === 'Prune deleted branches') {
      await this.runner.run(`Pruning ${picked}`, (signal) => this.git.pruneRemote(picked, signal), true);
    } else if (action === 'Remove') {
      if (await confirm(`Remove remote "${picked}"?`, 'Its remote branches disappear from this repository. Nothing is deleted on the server.', 'Remove')) {
        await this.runner.run(`Removing ${picked}`, () => this.git.removeRemote(picked));
      }
    }
  }
}
