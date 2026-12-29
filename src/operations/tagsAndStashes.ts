import * as vscode from 'vscode';
import { formatCommand, stashArgs, tagArgs, type StashOptions } from '../git/commands';
import type { DialogValues, GitStash } from '../shared/messages';
import type { RemoteOperations } from './remotes';
import { confirm, refNameError, short, type Runner } from './runner';

export class TagAndStashOperations {
  constructor(
    private readonly runner: Runner,
    private readonly remotes: RemoteOperations
  ) {}

  private get git() {
    return this.runner.git;
  }

  // ---- Tags ----

  async addTag(hash: string): Promise<void> {
    const remotes = await this.git.getRemotes();
    const target = hash === 'HEAD' ? hash : short(hash);
    const messageOf = (v: DialogValues) => (v.message as string).trim();
    const values = await this.runner.host.ask({
      title: `Add Tag at ${target}`,
      action: 'Add Tag',
      fields: [
        { kind: 'text', name: 'name', label: 'Name', value: '', placeholder: 'v1.0.0' },
        { kind: 'text', name: 'message', label: 'Message', value: '', multiline: true, hint: 'With a message, the tag also records you and the date' },
        ...(remotes.length
          ? [
              {
                kind: 'select' as const,
                name: 'remote',
                label: 'Push to',
                value: '',
                options: [{ value: '', label: 'Do not push' }, ...remotes.map((r) => ({ value: r, label: r }))],
              },
            ]
          : []),
      ],
      check: (v) => {
        const error = refNameError(v.name as string);
        return error === undefined ? { command: formatCommand(tagArgs(v.name as string, target, messageOf(v))) } : { error };
      },
    });
    if (!values) return;
    const name = values.name as string;
    const remote = values.remote as string | undefined;
    const isAdded = await this.runner.run(`Creating tag ${name}`, () => this.git.addTag(name, hash, messageOf(values)));
    if (isAdded && remote) await this.runner.run(`Pushing tag ${name}`, (signal) => this.git.pushTag(remote, name, signal), true);
  }

  async pickAndDeleteTag(): Promise<void> {
    const { tags } = await this.git.getRefs();
    if (tags.length === 0) {
      void vscode.window.showInformationMessage('BranchScope: This repository has no tags.');
      return;
    }
    const name = await vscode.window.showQuickPick(
      tags.map((t) => t.name),
      { placeHolder: 'Tag to delete' }
    );
    if (name) await this.deleteTag(name);
  }

  async deleteTag(name: string): Promise<void> {
    const local = 'Delete Tag';
    const everywhere = 'Delete Here and on Remote';
    const hasRemote = (await this.git.getRemotes()).length > 0;
    const choice = await vscode.window.showWarningMessage(
      `Delete tag "${name}"?`,
      { modal: true },
      ...(hasRemote ? [local, everywhere] : [local])
    );
    if (!choice) return;
    const remote = choice === everywhere ? await this.remotes.choose('Remote to delete the tag from') : undefined;
    if (choice === everywhere && !remote) return;
    await this.runner.run(
      `Deleting tag ${name}`,
      async (signal) => {
        if (remote) await this.git.deleteOnRemote(remote, `refs/tags/${name}`, signal);
        await this.git.deleteTag(name);
      },
      !!remote
    );
  }

  // ---- Stashes ----

  async stashChanges(): Promise<void> {
    const optionsOf = (v: DialogValues): StashOptions => ({
      message: (v.message as string).trim(),
      includeUntracked: !!v.includeUntracked,
      keepStaged: !!v.keepStaged,
    });
    const values = await this.runner.host.ask({
      title: 'Stash Changes',
      action: 'Stash',
      fields: [
        { kind: 'text', name: 'message', label: 'Message', value: '', placeholder: 'Optional' },
        { kind: 'check', name: 'includeUntracked', label: 'Include untracked files', value: true },
        { kind: 'check', name: 'keepStaged', label: 'Keep staged changes in the files', value: false, hint: 'They are stashed too, but stay in place' },
      ],
      check: (v) => ({ command: formatCommand(stashArgs(optionsOf(v))) }),
    });
    if (values) await this.runner.run('Stashing', () => this.git.stashChanges(optionsOf(values)));
  }

  async applyStash(action: 'apply' | 'pop', stash: GitStash): Promise<void> {
    await this.runner.run(action === 'apply' ? 'Applying stash' : 'Popping stash', () => this.git.stash(action, stash));
  }

  async dropStash(stash: GitStash): Promise<void> {
    if (await confirm(`Drop "${stash.message}"?`, 'The stashed changes will be lost.', 'Drop Stash')) {
      await this.runner.run('Dropping stash', () => this.git.stash('drop', stash));
    }
  }

  async branchFromStash(stash: GitStash): Promise<void> {
    const name = await this.runner.askName('Create Branch from Stash', 'Name', 'Create Branch');
    if (name) await this.runner.run(`Creating branch ${name}`, () => this.git.stashBranch(name, stash));
  }
}
