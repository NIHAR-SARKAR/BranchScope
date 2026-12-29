import * as fs from 'fs';
import * as path from 'path';
import * as vscode from 'vscode';
import { applyArgs, formatCommand, type ApplyOptions } from '../git/commands';
import { operationNames, UNCOMMITTED, type DialogValues } from '../shared/messages';
import { short, type Runner } from './runner';

const FILTERS = { Patches: ['patch', 'diff', 'mbox', 'eml'], 'All Files': ['*'] };

/** A file name made from a commit message. */
export function toFileName(subject: string): string {
  return subject.replace(/[^\p{L}\p{N}]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60).toLowerCase() || 'changes';
}

/** Whether a patch comes with an author and a message, so that it can become a commit. */
export const isMailPatch = (content: string) => /^From [0-9a-f]{40}|^(From|Subject|Date): /m.test(content.split(/^diff --git/m)[0]);

export class PatchOperations {
  constructor(private readonly runner: Runner) {}

  private get git() {
    return this.runner.git;
  }

  /** Writes commits, given newest first, or uncommitted changes to a file. */
  async create(hashes: string[]): Promise<void> {
    if (hashes.length === 0) {
      await this.createFromChanges();
      return;
    }
    const commits = await this.git.getSubjects([...hashes].reverse());
    const merge = commits.find((c) => c.parents.length > 1);
    if (merge) {
      void vscode.window.showWarningMessage(`BranchScope: ${short(merge.hash)} is a merge, which a patch cannot contain. Leave it out.`);
      return;
    }
    await this.save(toFileName(commits[0].subject), () => this.git.formatPatch(commits.map((c) => c.hash)));
  }

  private async createFromChanges(): Promise<void> {
    const { changes, staged } = await this.git.getStatus();
    if (changes === 0) {
      void vscode.window.showInformationMessage('BranchScope: There are no uncommitted changes.');
      return;
    }
    let onlyStaged = false;
    if (staged > 0) {
      const values = await this.runner.host.ask({
        title: 'Create Patch from Uncommitted Changes',
        action: 'Save…',
        fields: [
          {
            kind: 'radio',
            name: 'what',
            label: 'Include',
            value: 'all',
            options: [
              { value: 'all', label: 'All changes', hint: 'Also new files' },
              { value: 'staged', label: 'Only staged changes' },
            ],
          },
        ],
        check: () => ({}),
      });
      if (!values) return;
      onlyStaged = values.what === 'staged';
    }
    await this.save('changes', () => this.git.formatChanges(onlyStaged));
  }

  private async save(name: string, read: () => Promise<Buffer>): Promise<void> {
    // Beside the repository, because inside it would become an untracked file.
    const defaultUri = vscode.Uri.file(path.join(path.dirname(this.git.root), `${name}.patch`));
    const target = await vscode.window.showSaveDialog({ defaultUri, filters: FILTERS, title: 'Create Patch' });
    if (!target) return;
    await vscode.workspace.fs.writeFile(target, await read());
    vscode.window.setStatusBarMessage(`$(check) Saved ${path.basename(target.fsPath)}`, 5000);
  }

  async apply(): Promise<void> {
    const operation = await this.git.getOperation();
    if (operation) {
      void vscode.window.showWarningMessage(`BranchScope: Finish or abort the ${operationNames[operation]} first.`);
      return;
    }
    const chosen = await vscode.window.showOpenDialog({ canSelectMany: true, filters: FILTERS, title: 'Apply Patch', openLabel: 'Choose' });
    if (!chosen?.length) return;
    const files = chosen.map((uri) => uri.fsPath).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));
    const contents = await Promise.all(files.map((file) => fs.promises.readFile(file, 'utf8')));
    const canCommit = contents.every(isMailPatch);
    // Mail programs change the line endings of the whole text; git itself keeps those of the files.
    const keepLineEndings = !contents.some((c) => /^[^\n]*\r\n/.test(c));
    const [forward, backward, { changes }] = await Promise.all([this.git.checkPatch(files, false), this.git.checkPatch(files, true), this.git.getStatus()]);

    const checkOf = (v: DialogValues) => (v.how === 'reverse' ? backward : forward);
    const optionsOf = (v: DialogValues): ApplyOptions =>
      v.how === 'commits' ? { asCommits: true, keepLineEndings } : { merge: !!checkOf(v).problem, reverse: v.how === 'reverse' };
    const values = await this.runner.host.ask({
      title: files.length === 1 ? `Apply ${path.basename(files[0])}` : `Apply ${files.length} Patches`,
      action: 'Apply',
      fields: [
        {
          kind: 'radio',
          name: 'how',
          label: 'How',
          value: canCommit ? 'commits' : 'files',
          options: [
            ...(canCommit ? [{ value: 'commits', label: 'Create commits', hint: 'With the author and message from the patch' }] : []),
            { value: 'files', label: 'Only change files' },
            { value: 'reverse', label: 'Undo the patch', hint: 'Takes its changes out of your files' },
          ],
        },
      ],
      check: (v) => {
        const { paths, problem } = checkOf(v);
        return {
          list: paths,
          command: formatCommand(applyArgs(files.map((f) => path.basename(f)), optionsOf(v))),
          error: v.how === 'commits' && changes > 0 && problem ? 'The patch does not fit exactly. Commit or stash your changes first, so that Git can merge it.' : undefined,
          warning: problem && `The patch does not fit exactly, so Git will try to merge it. This can end in conflicts.\n${problem.split('\n')[0]}`,
        };
      },
    });
    if (!values) return;
    const options = optionsOf(values);
    const isDone = await this.runner.run('Applying the patch', () => this.git.applyPatch(files, options));
    if (isDone && !options.asCommits) this.runner.host.open(UNCOMMITTED);
  }
}
