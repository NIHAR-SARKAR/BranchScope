import * as path from 'path';
import * as vscode from 'vscode';
import { formatNote, NOTE_WIDTH, rankByAge } from './blameFormat';
import type { BlameLine } from './git/blame';
import { GitClient } from './git/gitClient';
import { findRoot, locateFile } from './repositories';
import { readRevisionUri, revisionUri } from './revisionFiles';
import { showOptions } from './diffProvider';

const EDIT_DELAY_MS = 600;

interface BlameTarget {
  root: string;
  path: string;
  /** The working file when not given. */
  ref?: string;
}

interface BlameSession {
  document: vscode.TextDocument;
  target: BlameTarget;
  lines: BlameLine[];
  /** Stops reading when the notes are no longer wanted, or a newer reading has begun. */
  reading?: AbortController;
  timer?: ReturnType<typeof setTimeout>;
}

const command = (name: string, argument: unknown) => `command:${name}?${encodeURIComponent(JSON.stringify([argument]))}`;

/** Shows beside each line of an editor who changed it last, and when. */
export class BlameNotes implements vscode.Disposable {
  private readonly sessions = new Map<string, BlameSession>();
  private readonly style = vscode.window.createTextEditorDecorationType({
    before: { color: new vscode.ThemeColor('descriptionForeground'), margin: '0 1.5em 0 0', width: `${NOTE_WIDTH}ch` },
  });
  private readonly disposables: vscode.Disposable[];

  constructor(private readonly showCommit: (root: string, hash: string) => Promise<void>) {
    const register = vscode.commands.registerCommand;
    this.disposables = [
      this.style,
      register('branchscope.toggleBlame', (resource?: unknown) => this.report(() => this.toggle(resource))),
      register('branchscope.openLineCommit', () => this.report(() => this.openLineCommit())),
      register('branchscope.blameBefore', (line?: unknown) => this.report(() => this.blameBefore(typeof line === 'number' ? line : undefined))),
      // Only used by the links in the notes.
      register('branchscope.showCommit', ({ root, hash }: { root: string; hash: string }) => this.report(() => this.showCommit(root, hash))),
      vscode.window.onDidChangeVisibleTextEditors(() => this.sessions.forEach((s) => this.render(s))),
      vscode.window.onDidChangeActiveTextEditor(() => this.updateContext()),
      vscode.workspace.onDidCloseTextDocument((d) => this.close(d)),
      vscode.workspace.onDidChangeTextDocument((e) => {
        const session = this.sessions.get(e.document.uri.toString());
        if (!session || e.contentChanges.length === 0) return;
        clearTimeout(session.timer);
        session.timer = setTimeout(() => void this.report(() => this.read(session)), EDIT_DELAY_MS);
      }),
    ];
  }

  dispose(): void {
    this.sessions.forEach((s) => this.close(s.document));
    this.disposables.forEach((d) => d.dispose());
  }

  private async report(action: () => Promise<void>): Promise<void> {
    try {
      await action();
    } catch (err) {
      void vscode.window.showErrorMessage(`BranchScope: ${(err as Error).message}`);
    }
  }

  /** Opens a file at a commit with notes. */
  async open(root: string, ref: string, filePath: string, line?: number): Promise<void> {
    const document = await vscode.workspace.openTextDocument(revisionUri(filePath, { root, ref, path: filePath }));
    await this.show(document, { root, path: filePath, ref }, line);
  }

  /** Opens a file from the folder with notes. */
  async openWorkingFile(root: string, filePath: string): Promise<void> {
    const document = await vscode.workspace.openTextDocument(vscode.Uri.file(path.join(root, filePath)));
    await this.show(document, { root, path: filePath });
  }

  private async show(document: vscode.TextDocument, target: BlameTarget, line?: number): Promise<void> {
    const editor = await vscode.window.showTextDocument(document, showOptions());
    if (line !== undefined) {
      const position = new vscode.Position(Math.min(line, document.lineCount - 1), 0);
      editor.selection = new vscode.Selection(position, position);
      editor.revealRange(new vscode.Range(position, position), vscode.TextEditorRevealType.InCenter);
    }
    if (!this.sessions.has(document.uri.toString())) await this.start(document, target);
  }

  private async toggle(resource?: unknown): Promise<void> {
    if (resource instanceof vscode.Uri && resource.toString() !== vscode.window.activeTextEditor?.document.uri.toString()) {
      await vscode.window.showTextDocument(resource, { preview: true });
    }
    const document = vscode.window.activeTextEditor?.document;
    if (!document) {
      void vscode.window.showWarningMessage('BranchScope: Open a file to see who changed its lines.');
    } else if (this.sessions.has(document.uri.toString())) {
      this.close(document);
    } else {
      const target = await this.locate(document);
      if (target) await this.start(document, target);
      else void vscode.window.showWarningMessage('BranchScope: This file is not in a Git repository.');
    }
  }

  private async locate({ uri }: vscode.TextDocument): Promise<BlameTarget | undefined> {
    const source = readRevisionUri(uri);
    if (source) return 'path' in source && source.ref ? { root: source.root, path: source.path, ref: source.ref } : undefined;
    if (uri.scheme !== 'file') return undefined;
    const root = await findRoot(path.dirname(uri.fsPath));
    return root ? { root, path: await locateFile(uri.fsPath) } : undefined;
  }

  private async start(document: vscode.TextDocument, target: BlameTarget): Promise<void> {
    const session: BlameSession = { document, target, lines: [] };
    this.sessions.set(document.uri.toString(), session);
    this.updateContext();
    try {
      await vscode.window.withProgress({ location: vscode.ProgressLocation.Window, title: 'BranchScope: Reading blame' }, () => this.read(session));
    } catch (err) {
      this.close(document);
      throw err;
    }
  }

  private async read(session: BlameSession): Promise<void> {
    const { document, target } = session;
    session.reading?.abort();
    const reading = new AbortController();
    session.reading = reading;
    try {
      const content = document.isDirty ? document.getText() : undefined;
      const lines = await new GitClient(target.root).blame(target.path, { ref: target.ref, content, signal: reading.signal });
      if (reading.signal.aborted) return;
      session.lines = lines;
      this.render(session);
    } catch (err) {
      if (!reading.signal.aborted) throw err;
    }
  }

  private close(document: vscode.TextDocument): void {
    const session = this.sessions.get(document.uri.toString());
    if (!session) return;
    clearTimeout(session.timer);
    session.reading?.abort();
    this.sessions.delete(document.uri.toString());
    vscode.window.visibleTextEditors.filter((e) => e.document === document).forEach((e) => e.setDecorations(this.style, []));
    this.updateContext();
  }

  private updateContext(): void {
    const document = vscode.window.activeTextEditor?.document;
    void vscode.commands.executeCommand('setContext', 'branchscope.hasBlame', !!document && this.sessions.has(document.uri.toString()));
  }

  private render({ document, target, lines }: BlameSession): void {
    const editors = vscode.window.visibleTextEditors.filter((e) => e.document === document);
    if (editors.length === 0 || lines.length === 0) return;
    const now = Date.now() / 1000;
    const ranks = rankByAge(lines);
    const notes: vscode.DecorationOptions[] = [];
    for (let i = 0; i < Math.min(lines.length, document.lineCount); i++) {
      const line = lines[i];
      if (!line) continue;
      const isFirst = lines[i - 1]?.commit !== line.commit;
      const rank = ranks.get(line.commit);
      notes.push({
        range: new vscode.Range(i, 0, i, 0),
        hoverMessage: this.describe(line, i, target),
        renderOptions: {
          before: {
            contentText: isFirst ? formatNote(line.commit, now) : '\u00a0',
            // The newer, the stronger. Readable on dark and light backgrounds.
            backgroundColor: rank === undefined ? 'rgba(63, 185, 80, 0.25)' : `rgba(47, 129, 247, ${(0.04 + rank * 0.34).toFixed(2)})`,
          },
        },
      });
    }
    editors.forEach((e) => e.setDecorations(this.style, notes));
  }

  private describe({ commit }: BlameLine, line: number, { root }: BlameTarget): vscode.MarkdownString {
    const text = new vscode.MarkdownString();
    // Messages can contain anything, so links work only for these commands, and texts are added as plain text.
    text.isTrusted = { enabledCommands: ['branchscope.showCommit', 'branchscope.blameBefore'] };
    if (commit.isUncommitted) return text.appendText('This line is not committed yet.');
    text.appendMarkdown('**').appendText(commit.summary).appendMarkdown('**\n\n');
    text.appendText(`${commit.author} • ${new Date(commit.time * 1000).toLocaleString()}`);
    text.appendMarkdown(`\n\n[Show ${commit.hash.slice(0, 7)} in Graph](${command('branchscope.showCommit', { root, hash: commit.hash })})`);
    if (commit.previous) text.appendMarkdown(` • [Blame Before This Change](${command('branchscope.blameBefore', line)})`);
    return text;
  }

  /** The note at the cursor or at the given line. */
  private current(line?: number): { session: BlameSession; at: BlameLine } | undefined {
    const editor = vscode.window.activeTextEditor;
    const session = editor && this.sessions.get(editor.document.uri.toString());
    const at = session?.lines[line ?? editor!.selection.active.line];
    if (session && at) return { session, at };
    void vscode.window.showWarningMessage('BranchScope: Turn on blame for this file first.');
    return undefined;
  }

  private async openLineCommit(): Promise<void> {
    const current = this.current();
    if (!current) return;
    const { session, at } = current;
    if (at.commit.isUncommitted) void vscode.window.showInformationMessage('BranchScope: This line is not committed yet.');
    else await this.showCommit(session.target.root, at.commit.hash);
  }

  /** Opens the file as it was before the line got its present form. */
  private async blameBefore(line?: number): Promise<void> {
    const current = this.current(line);
    if (!current) return;
    const { commit, originalLine } = current.at;
    if (commit.previous) await this.open(current.session.target.root, commit.previous.hash, commit.previous.path, originalLine - 1);
    else void vscode.window.showInformationMessage('BranchScope: There is no earlier version. The file was new in this commit.');
  }
}
