import { brandStyles } from '../shared/brand';

export const css = `${brandStyles}
:root {
  --bg: var(--vscode-editor-background);
  --fg: var(--vscode-editor-foreground);
  --muted: var(--vscode-descriptionForeground, var(--fg));
  --surface: var(--vscode-sideBar-background, var(--bg));
  --border: var(--vscode-panel-border, rgba(128, 128, 128, 0.25));
  --hover: var(--vscode-list-hoverBackground, rgba(128, 128, 128, 0.12));
  --selected: var(--vscode-list-inactiveSelectionBackground, rgba(128, 128, 128, 0.2));
  --accent: var(--vscode-focusBorder);
  --link: var(--vscode-textLink-foreground);
  --mono: var(--vscode-editor-font-family, monospace);
  --added: var(--vscode-gitDecoration-addedResourceForeground, #3fb950);
  --modified: var(--vscode-gitDecoration-modifiedResourceForeground, #d29922);
  --deleted: var(--vscode-gitDecoration-deletedResourceForeground, #f85149);
  --renamed: var(--vscode-gitDecoration-renamedResourceForeground, #58a6ff);
}
* { box-sizing: border-box; }
body { background: var(--bg); color: var(--fg); font-family: var(--vscode-font-family); font-size: 13px; }
button, input, select, textarea { font: inherit; color: inherit; }
a { color: var(--link); text-decoration: none; }
a:hover { text-decoration: underline; }
:focus-visible { outline: 1px solid var(--accent); outline-offset: -1px; }
.icon { flex-shrink: 0; }
.hidden-text { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.grow { flex: 1; min-width: 0; }
.ellipsis { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.muted { color: var(--muted); }
.added { color: var(--added); }
.deleted { color: var(--deleted); }
.modified { color: var(--modified); }
.hint { display: block; color: var(--muted); font-size: 11px; line-height: 1.35; }
input[type=checkbox], input[type=radio] { flex-shrink: 0; margin: 0; accent-color: var(--brand-strong); cursor: pointer; }
code { font-family: var(--mono); font-size: 0.92em; padding: 0 4px; border-radius: 4px; background: var(--vscode-textCodeBlock-background, rgba(128, 128, 128, 0.18)); }

.app { display: flex; flex-direction: column; height: 100vh; overflow: hidden; }
.main { display: flex; flex: 1; min-height: 0; }
.main.bottom { flex-direction: column; }
.center { position: relative; display: flex; flex: 1; min-width: 0; min-height: 0; }

.icon-button { display: inline-flex; align-items: center; gap: 4px; height: 28px; padding: 0 6px; border: 0; border-radius: 6px; background: transparent; cursor: pointer; font-size: 12px; }
.icon-button:hover:not(:disabled) { background: var(--vscode-toolbar-hoverBackground, var(--hover)); }
.icon-button.active { background: var(--vscode-inputOption-activeBackground, var(--selected)); color: var(--vscode-inputOption-activeForeground, var(--fg)); }
.icon-button:disabled { opacity: 0.4; cursor: default; }
.count { min-width: 16px; padding: 0 4px; border-radius: 8px; font-size: 10px; line-height: 16px; text-align: center; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
.button { height: 26px; padding: 0 12px; border: 1px solid var(--vscode-button-border, var(--border)); border-radius: 6px; cursor: pointer; background: var(--vscode-button-secondaryBackground, var(--selected)); color: var(--vscode-button-secondaryForeground, var(--fg)); }
.button.primary { border-color: transparent; background: var(--brand-strong); color: var(--on-brand); }
.button:disabled { opacity: 0.5; cursor: default; }

.button.danger { background: var(--vscode-statusBarItem-errorBackground, #c72e2e); color: var(--vscode-statusBarItem-errorForeground, #fff); }
.input { width: 100%; min-height: 28px; padding: 4px 8px; border: 1px solid var(--vscode-input-border, var(--border)); border-radius: 6px; outline: 0; background: var(--vscode-input-background); color: var(--vscode-input-foreground); }
.input:focus { border-color: var(--accent); }
.input::placeholder { color: var(--vscode-input-placeholderForeground, var(--muted)); }
select.input { background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); }
textarea.input { display: block; resize: vertical; line-height: 1.4; }
.field { display: flex; flex-direction: column; gap: 4px; font-size: 12px; }
.check { display: flex; align-items: flex-start; gap: 7px; cursor: pointer; line-height: 1.35; }
.check input { margin-top: 2px; }
.note { padding: 6px 10px; border-radius: 6px; font-size: 12px; line-height: 1.4; }
.note.warning { background: var(--vscode-inputValidation-warningBackground, rgba(200, 150, 0, 0.2)); }
.note.error { background: var(--vscode-inputValidation-errorBackground, rgba(200, 0, 0, 0.2)); }

.dialog-backdrop { position: fixed; inset: 0; z-index: 90; display: flex; align-items: flex-start; justify-content: center; padding: 8vh 12px 12px; background: rgba(0, 0, 0, 0.35); }
.dialog { display: flex; flex-direction: column; width: 460px; max-width: 100%; max-height: 100%; border: 1px solid var(--vscode-widget-border, var(--border)); border-radius: 10px; background: var(--vscode-editorWidget-background, var(--surface)); color: var(--vscode-editorWidget-foreground, var(--fg)); box-shadow: 0 10px 40px rgba(0, 0, 0, 0.4); }
.dialog form { display: contents; }
.dialog h2 { margin: 0; padding: 16px 18px 10px; font-size: 15px; overflow-wrap: anywhere; }
.dialog-body { display: flex; flex-direction: column; gap: 12px; padding: 4px 18px; overflow-y: auto; }
.dialog-body > * { flex-shrink: 0; }
.dialog fieldset { display: flex; flex-direction: column; gap: 8px; margin: 0; padding: 0; border: 0; }
.dialog legend { padding: 0 0 6px; font-size: 12px; }
.dialog-list { max-height: 180px; overflow: auto; padding: 6px 10px; border: 1px solid var(--border); border-radius: 6px; font-family: var(--mono); font-size: 12px; line-height: 1.6; white-space: nowrap; }
.command { display: block; padding: 7px 10px; border-radius: 6px; font-size: 11px; line-height: 1.45; color: var(--muted); overflow-wrap: anywhere; user-select: text; }
.dialog-buttons { display: flex; justify-content: flex-end; gap: 8px; padding: 14px 18px 16px; }

.toolbar { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; padding: 6px 10px; border-bottom: 1px solid var(--border); }
.toolbar .group { display: flex; align-items: center; gap: 2px; }
.repo { max-width: 180px; height: 28px; border: 0; border-radius: 6px; background: transparent; font-weight: 600; cursor: pointer; }
.repo option { background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); }
.repo-name { font-weight: 600; max-width: 180px; padding: 0 4px; }
.pill { display: inline-flex; align-items: center; gap: 5px; max-width: 220px; height: 24px; padding: 0 10px; border: 1px solid var(--border); border-radius: 12px; background: transparent; cursor: pointer; font-size: 12px; }
.pill:hover { background: var(--hover); }
.pill.static { cursor: default; }
.search { display: flex; align-items: center; flex: 1 1 240px; max-width: 560px; height: 28px; margin: 0 auto; padding: 0 4px 0 8px; gap: 4px; border: 1px solid var(--vscode-input-border, var(--border)); border-radius: 8px; background: var(--vscode-input-background); color: var(--vscode-input-foreground); }
.search:focus-within { border-color: var(--accent); }
.search input { flex: 1; min-width: 40px; border: 0; outline: 0; background: transparent; }
.search select { border: 0; outline: 0; background: transparent; color: var(--muted); font-size: 12px; cursor: pointer; }
.search option { background: var(--vscode-dropdown-background); color: var(--vscode-dropdown-foreground); }
.search .icon-button { height: 22px; padding: 0 3px; }

.search.invalid { border-color: var(--vscode-inputValidation-errorBorder, var(--deleted)); }
.regex { font-family: var(--mono); }
.filter-bar { display: flex; flex-wrap: wrap; align-items: flex-end; gap: 8px 10px; padding: 8px 12px; border-bottom: 1px solid var(--border); background: var(--surface); font-size: 12px; }
.filter-bar label:not(.check) { display: flex; flex-direction: column; gap: 3px; color: var(--muted); font-size: 11px; }
.filter-bar .input { width: 140px; min-height: 26px; height: 26px; }
.filter-bar .check { align-items: center; height: 26px; }
.filter-bar .check input { margin: 0; }
input[type=date] { color-scheme: light dark; }
.vscode-dark input[type=date], .vscode-high-contrast input[type=date] { color-scheme: dark; }
.vscode-light input[type=date] { color-scheme: light; }

.banner { display: flex; align-items: center; gap: 8px; padding: 6px 12px; border-bottom: 1px solid var(--border); background: var(--vscode-inputValidation-warningBackground, rgba(200, 150, 0, 0.2)); }
.banner.error { background: var(--vscode-inputValidation-errorBackground, rgba(200, 0, 0, 0.2)); }

.sidebar { width: 230px; flex-shrink: 0; overflow-y: auto; border-right: 1px solid var(--border); background: var(--surface); padding-bottom: 12px; }
.sidebar .filter { position: sticky; top: 0; z-index: 1; padding: 8px; background: var(--surface); }
.sidebar .filter input { width: 100%; height: 26px; padding: 0 8px; border: 1px solid var(--vscode-input-border, var(--border)); border-radius: 6px; outline: 0; background: var(--vscode-input-background); }
.chips { display: flex; flex-wrap: wrap; gap: 4px; padding: 0 8px 6px; }
.chip { height: 20px; padding: 0 8px; border: 1px solid var(--border); border-radius: 10px; background: transparent; font-size: 11px; cursor: pointer; }
.chip:hover { background: var(--hover); }
.section { display: flex; align-items: center; gap: 4px; width: 100%; height: 26px; padding: 0 8px; border: 0; background: transparent; cursor: pointer; font-size: 11px; font-weight: 600; text-transform: uppercase; letter-spacing: 0.04em; color: var(--muted); }
.section .icon { transition: transform 0.12s; }
.section.open .icon { transform: rotate(90deg); }
.side-item { display: flex; align-items: center; gap: 6px; height: 26px; padding: 0 6px 0 14px; cursor: pointer; font-size: 12px; }
.side-item:hover { background: var(--hover); }
.side-item.hidden-ref .ellipsis { opacity: 0.45; text-decoration: line-through; }
.side-item.current .ellipsis { font-weight: 700; }
.side-item .icon-button { height: 20px; padding: 0 2px; opacity: 0; }
.side-item:hover .icon-button, .side-item.hidden-ref .icon-button, .side-item .icon-button:focus-visible { opacity: 0.8; }
.dot { width: 8px; height: 8px; border-radius: 50%; flex-shrink: 0; }

.graph { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.graph-header { display: grid; align-items: center; height: 26px; flex-shrink: 0; border-bottom: 1px solid var(--border); font-size: 11px; font-weight: 600; color: var(--muted); user-select: none; }
.graph-header > div { position: relative; padding: 0 8px; }
.column-resizer { position: absolute; left: -4px; top: 0; bottom: 0; width: 8px; cursor: col-resize; }
.column-resizer:hover { background: var(--accent); opacity: 0.5; }
.viewport { position: relative; flex: 1; min-height: 0; }
.scroller { position: absolute; inset: 0; overflow: hidden auto; }
.viewport canvas { position: absolute; top: 0; left: 0; pointer-events: none; }
.row { position: absolute; left: 0; right: 0; display: grid; align-items: center; cursor: pointer; transition: opacity 0.12s; }
.row:hover { background: var(--hover); }

.row .cell { padding: 0 8px; color: var(--muted); font-size: 12px; }
.row.selected { background: var(--selected); }
.row.selected .cell { color: var(--vscode-list-inactiveSelectionForeground, var(--fg)); }
.row.compared { box-shadow: inset 2px 0 var(--accent); }
.row.dimmed { opacity: 0.3; }
.row.muted-row .message { opacity: 0.72; }
.row.muted-row .cell { opacity: 0.82; }
.row .hash { font-family: var(--mono); text-align: right; }
.description { display: flex; align-items: center; gap: 6px; height: 100%; min-width: 0; padding: 0 8px; overflow: hidden; }
.author { display: flex; align-items: center; gap: 6px; }
.avatar { display: inline-flex; align-items: center; justify-content: center; width: 18px; height: 18px; border-radius: 50%; flex-shrink: 0; color: #fff; font-size: 9px; font-weight: 700; }
.avatar.large { width: 32px; height: 32px; font-size: 13px; }
.ref { display: inline-flex; align-items: center; flex-shrink: 0; max-width: 240px; height: 18px; overflow: hidden; border-radius: 9px; color: #fff; font-size: 11px; font-weight: 600; cursor: grab; }
.ref-part { display: inline-flex; align-items: center; gap: 3px; height: 100%; min-width: 0; padding: 0 7px; }
.ref-part + .ref-part { background: rgba(0, 0, 0, 0.25); font-weight: 400; }
.ref.current { box-shadow: 0 0 0 1px var(--bg), 0 0 0 2.5px var(--fg); }
.ref.drop-target { box-shadow: 0 0 0 1px var(--bg), 0 0 0 3px var(--accent); }
.ref.tag { background: transparent; color: var(--fg); border: 1px solid var(--muted); cursor: pointer; }
.load-more { position: absolute; left: 50%; transform: translateX(-50%); }
.empty { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; color: var(--muted); pointer-events: none; }
.progress { position: absolute; top: 0; left: 0; right: 0; height: 2px; overflow: hidden; z-index: 2; pointer-events: none; }
.progress::after { content: ''; display: block; width: 30%; height: 100%; background: var(--brand); animation: slide 1.1s linear infinite; }
@keyframes slide { from { transform: translateX(-100%); } to { transform: translateX(430%); } }

.scroller:focus { outline: 0; }
.scroller:focus-visible .row.selected { outline: 1px solid var(--accent); outline-offset: -1px; }
.details:focus { outline: 0; }
.details:focus-visible { outline: 1px solid var(--accent); outline-offset: -1px; }

.tips { position: absolute; right: 18px; bottom: 16px; z-index: 5; width: 320px; max-width: calc(100% - 36px); padding: 12px 14px; border: 1px solid var(--vscode-widget-border, var(--border)); border-radius: 10px; background: var(--vscode-editorWidget-background, var(--surface)); color: var(--vscode-editorWidget-foreground, var(--fg)); box-shadow: 0 6px 24px rgba(0, 0, 0, 0.3); }
.tips-header { display: flex; align-items: center; gap: 8px; }
.tips-header .muted { font-size: 11px; }
.tips p { margin: 6px 0 12px; line-height: 1.45; }
.tips-buttons { display: flex; gap: 6px; }

.row.run .message { color: var(--muted); font-size: 12px; }
.row.run .message::before { content: '⋯ '; }
.mark { flex-shrink: 0; padding: 0 7px; border: 1px solid currentColor; border-radius: 9px; font-size: 11px; font-weight: 600; line-height: 16px; }
.mark-good { color: var(--added); }
.mark-bad { color: var(--deleted); }
.mark-skipped, .mark-lost { color: var(--modified); }

.reflog { display: flex; flex-direction: column; gap: 8px; flex: 1; min-width: 0; min-height: 0; padding: 14px 10px 0; font-size: 12px; }
.reflog header { display: flex; align-items: flex-start; padding: 0 8px; }
.reflog h2 { margin: 0 0 4px; font-size: 15px; overflow-wrap: anywhere; }
.reflog p { margin: 0; }
.reflog > .check { padding: 0 8px; }
.reflog-list { flex: 1; min-height: 0; overflow-y: auto; }
.reflog-list > p { padding: 8px; }
.reflog-entry { display: flex; align-items: center; gap: 12px; padding: 5px 8px; border-radius: 6px; cursor: pointer; line-height: 1.4; }
.reflog-entry:hover { background: var(--hover); }
.reflog-entry.selected { background: var(--selected); }
.reflog-entry > * { flex-shrink: 0; }
.reflog-entry > .grow { flex-shrink: 1; }

.link.back { margin-bottom: 10px; font-family: inherit; }
.files-tree { margin-top: 8px; }

.rebase { display: flex; flex-direction: column; flex: 1; min-width: 0; min-height: 0; }
.rebase header { padding: 14px 18px 10px; }
.rebase h2 { margin: 0 0 4px; font-size: 15px; overflow-wrap: anywhere; }
.rebase p { margin: 0; font-size: 12px; }
.rebase-list { flex: 1; min-height: 0; overflow-y: auto; padding: 0 10px; }
.rebase-step { margin: 2px 0; padding: 4px 8px; border: 1px solid transparent; border-radius: 8px; }
.rebase-step:hover { background: var(--hover); }
.rebase-step:focus { outline: 1px solid var(--accent); background: var(--selected); }
.rebase-step.drop-above { box-shadow: 0 -2px var(--accent); }
.rebase-step.drop-below { box-shadow: 0 2px var(--accent); }
.rebase-step textarea { width: auto; min-width: min(420px, 100%); margin: 6px 0 4px 26px; }
.rebase-row { display: flex; align-items: center; gap: 8px; min-height: 28px; }
.rebase-row select.input { width: 92px; flex-shrink: 0; padding: 2px 4px; }
.rebase-row .icon-button { height: 22px; padding: 0 2px; }
.rebase-author { flex: 0 1 130px; font-size: 12px; }
.handle { display: inline-flex; cursor: grab; color: var(--muted); }
.action-squash .rebase-row, .action-fixup .rebase-row { padding-left: 26px; }
.action-drop .subject { opacity: 0.55; text-decoration: line-through; }
.action-drop select { color: var(--deleted); }
.action-reword select, .action-edit select, .action-squash select, .action-fixup select { color: var(--modified); }
.rebase footer { display: flex; flex-direction: column; gap: 10px; padding: 12px 18px; border-top: 1px solid var(--border); }
.rebase-buttons { display: flex; align-items: center; gap: 8px; }
.chip.static { display: inline-flex; align-items: center; flex-shrink: 0; cursor: default; }

.resizer { flex-shrink: 0; background: var(--border); background-clip: content-box; }
.resizer.vertical { width: 7px; padding: 0 3px; cursor: col-resize; margin: 0 -3px; z-index: 3; }
.resizer.horizontal { height: 7px; padding: 3px 0; cursor: row-resize; margin: -3px 0; z-index: 3; }
.resizer:hover { background-color: var(--accent); }
.details { display: flex; flex-direction: column; flex-shrink: 0; min-width: 0; min-height: 0; background: var(--surface); }
.details-header { display: flex; align-items: center; gap: 4px; padding: 6px 6px 6px 14px; border-bottom: 1px solid var(--border); }
.details-body { flex: 1; min-height: 0; overflow: auto; padding: 14px; }
.details h2 { margin: 0 0 8px; font-size: 14px; line-height: 1.35; overflow-wrap: anywhere; }
.message-body { margin: 0 0 12px; white-space: pre-wrap; overflow-wrap: anywhere; line-height: 1.45; }
.person { display: flex; align-items: center; gap: 10px; margin-bottom: 12px; }
.facts { display: grid; grid-template-columns: auto 1fr; gap: 4px 12px; margin-bottom: 12px; font-size: 12px; }
.facts > :nth-child(odd) { color: var(--muted); }
.link { padding: 0; border: 0; background: none; color: var(--link); cursor: pointer; font-family: var(--mono); font-size: 12px; }
.link:hover { text-decoration: underline; }
.actions { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 12px; }
.files-header { display: flex; align-items: center; gap: 6px; margin: 4px 0; font-size: 12px; }
.file, .folder { display: flex; align-items: center; gap: 6px; width: 100%; height: 24px; padding-right: 6px; border-radius: 4px; cursor: pointer; font-size: 12px; }
.file:hover, .folder:hover { background: var(--hover); }
.file.unreviewed .file-name { font-weight: 700; }
.file.reviewed { opacity: 0.6; }
.status { width: 14px; flex-shrink: 0; text-align: center; font-family: var(--mono); font-size: 11px; font-weight: 700; }
.status-A, .status-U { color: var(--added); }
.status-M, .status-T { color: var(--modified); }
.status-D { color: var(--deleted); }
.status-R, .status-C { color: var(--renamed); }
.bar { height: 4px; margin: 6px 0 10px; border-radius: 2px; background: var(--border); overflow: hidden; }
.bar > div { height: 100%; background: var(--added); transition: width 0.2s; }

.commit-form { display: flex; flex-direction: column; gap: 8px; }
.commit-options { display: flex; flex-wrap: wrap; align-items: center; gap: 4px 12px; font-size: 12px; }
.commit-options .icon-button { height: 22px; padding: 0 2px; }
.commit-more { display: flex; flex-direction: column; gap: 8px; }
.folder-name { font-size: 11px; }
.conflict { margin-bottom: 8px; }
.conflict .hint, .conflict-actions { padding-left: 20px; }
.conflict-actions { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 4px; }
.conflict-actions .chip { max-width: 180px; }

.menu { position: fixed; z-index: 100; min-width: 200px; max-height: 100vh; overflow-y: auto; padding: 4px; border: 1px solid var(--vscode-menu-border, var(--border)); border-radius: 8px; background: var(--vscode-menu-background, var(--surface)); color: var(--vscode-menu-foreground, var(--fg)); box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35); }
.menu-item { display: flex; align-items: center; gap: 8px; width: 100%; height: 26px; padding: 0 12px 0 8px; border: 0; border-radius: 5px; background: transparent; text-align: left; cursor: pointer; white-space: nowrap; }
.menu-item:hover, .menu-item:focus { outline: 0; background: var(--vscode-menu-selectionBackground, var(--hover)); color: var(--vscode-menu-selectionForeground, inherit); }
.menu-item.danger:not(:hover):not(:focus) { color: var(--vscode-errorForeground, var(--deleted)); }
.menu-check { width: 16px; display: inline-flex; }
.menu-separator { height: 1px; margin: 4px 6px; background: var(--border); }
.backdrop { position: fixed; inset: 0; z-index: 99; }
.hover-card { position: fixed; z-index: 50; padding: 12px; border: 1px solid var(--vscode-editorHoverWidget-border, var(--border)); border-radius: 8px; background: var(--vscode-editorHoverWidget-background, var(--surface)); box-shadow: 0 6px 24px rgba(0, 0, 0, 0.35); pointer-events: none; font-size: 12px; }
.hover-card .refs { display: flex; flex-wrap: wrap; gap: 4px; margin-top: 6px; }
.hover-card .refs span { max-width: 100%; padding: 0 7px; border-radius: 9px; line-height: 18px; background: var(--vscode-badge-background); color: var(--vscode-badge-foreground); }
@media (prefers-reduced-motion: reduce) { * { animation: none !important; transition: none !important; } }
`;
