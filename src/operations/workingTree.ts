import * as path from 'path';
import * as vscode from 'vscode';
import type { ChangedFile, CommitOptions, ConflictFile } from '../shared/messages';
import type { RemoteOperations } from './remotes';
import { confirm, type Runner } from './runner';

const MAX_NAMES = 10;

const countOf = (items: unknown[], noun = 'file') => `${items.length} ${noun}${items.length === 1 ? '' : 's'}`;

function listNames(names: string[]): string {
  const more = names.length - MAX_NAMES;
  return [...names.slice(0, MAX_NAMES), ...(more > 0 ? [`… and ${more} more`] : [])].join('\n');
}

export class WorkingTreeOperations {
  constructor(
    private readonly runner: Runner,
    private readonly remotes: RemoteOperations
  ) {}

  private get git() {
    return this.runner.git;
  }

  async stage(files: ChangedFile[]): Promise<void> {
    await this.runner.runQuick(() => this.git.stage(files));
  }

  async unstage(files: ChangedFile[]): Promise<void> {
    await this.runner.runQuick(() => this.git.unstage(files));
  }

  async ignore(pattern: string): Promise<void> {
    await this.runner.runQuick(() => this.git.ignore(pattern));
  }

  async resolve(files: ConflictFile[], using: 'ours' | 'theirs' | 'file'): Promise<void> {
    if (using === 'file') {
      const [file] = files;
      if (
        (await this.git.hasConflictMarkers(file.path)) &&
        !(await confirm(`"${file.path}" still contains conflict markers.`, 'Lines such as <<<<<<< would become part of the file.', 'Mark as Resolved Anyway'))
      ) {
        return;
      }
    }
    await this.runner.runQuick(async () => {
      for (const file of files) await this.git.resolveConflict(file, using);
    });
  }

  /** Undoes changes to tracked files, and deletes untracked ones. */
  async discardFiles(files: ChangedFile[]): Promise<void> {
    const untracked = files.filter((f) => f.status === 'U');
    const tracked = files.filter((f) => f.status !== 'U');
    const only = files.length === 1 ? `"${files[0].path}"` : undefined;
    const question = tracked.length
      ? `Discard the unstaged changes of ${only ?? countOf(files)}?`
      : `Delete ${only ?? countOf(files)}?`;
    const detail = [
      !only && listNames(files.map((f) => f.path)),
      tracked.length > 0 && 'These changes will be permanently lost.',
      untracked.length > 0 && (tracked.length ? 'Untracked files are moved to the recycle bin.' : 'Moves to the recycle bin.'),
    ];
    if (!(await confirm(question, detail.filter(Boolean).join('\n\n'), tracked.length ? 'Discard Changes' : 'Delete'))) return;
    await this.runner.runQuick(async () => {
      await this.git.discard(tracked);
      await this.delete(untracked.map((f) => f.path));
    });
  }

  async discardAll(): Promise<void> {
    if (await confirm('Discard all uncommitted changes?', 'Changes to tracked files, staged or not, will be permanently lost.', 'Discard Changes')) {
      await this.runner.run('Discarding changes', () => this.git.reset('HEAD', 'hard'));
    }
  }

  async clean(): Promise<void> {
    const [untracked, all] = await Promise.all([this.git.getCleanable(false), this.git.getCleanable(true)]);
    if (all.length === 0) {
      void vscode.window.showInformationMessage('BranchScope: There are no untracked files.');
      return;
    }
    const listOf = (includeIgnored: unknown) => (includeIgnored ? all : untracked);
    const values = await this.runner.host.ask({
      title: 'Delete Untracked Files',
      action: 'Delete',
      fields: [
        {
          kind: 'check',
          name: 'includeIgnored',
          label: 'Include ignored files',
          value: false,
          hint: 'Such as build results, but also local settings and passwords kept out of Git',
        },
      ],
      check: ({ includeIgnored }) => {
        const list = listOf(includeIgnored);
        if (list.length === 0) return { list, error: 'There are only ignored files.' };
        return { list, warning: `${countOf(list, 'item')} will be moved to the recycle bin.` };
      },
    });
    if (values) await this.runner.run('Deleting untracked files', () => this.delete(listOf(values.includeIgnored)));
  }

  /** Moves files and folders to the recycle bin. Asks again where the system has none. */
  private async delete(paths: string[]): Promise<void> {
    const failed: vscode.Uri[] = [];
    for (const name of paths) {
      const uri = vscode.Uri.file(path.join(this.git.root, name));
      try {
        await vscode.workspace.fs.delete(uri, { recursive: true, useTrash: true });
      } catch {
        failed.push(uri);
      }
    }
    if (failed.length === 0) return;
    const names = listNames(failed.map((uri) => path.relative(this.git.root, uri.fsPath)));
    if (!(await confirm(`${countOf(failed, 'item')} could not be moved to the recycle bin. Delete permanently?`, names, 'Delete Permanently'))) return;
    for (const uri of failed) await vscode.workspace.fs.delete(uri, { recursive: true, useTrash: false });
  }

  /** Stages `files` and commits. */
  async commit(options: CommitOptions, files: ChangedFile[], push: boolean): Promise<void> {
    if (options.amend) {
      const { headPushedTo } = await this.git.getWorkingTree();
      if (
        headPushedTo &&
        !(await confirm(
          'Amend a commit that is already pushed?',
          `It is on ${headPushedTo}. Amending replaces it, so you will have to force push, and others who have it will have to repair their branches.`,
          'Amend Anyway'
        ))
      ) {
        return;
      }
    }
    const action = async () => {
      await this.git.stage(files);
      await this.git.commit(options);
    };
    const isCommitted = await (options.amend ? this.runner.runRewrite('Amend the last commit', 'soft', action) : this.runner.run('Committing', action));
    if (!isCommitted) return;
    this.runner.host.onCommitted(options.message);
    if (push) await this.remotes.push();
  }
}
