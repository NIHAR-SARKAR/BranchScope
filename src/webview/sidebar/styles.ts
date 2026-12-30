import { brandStyles } from '../../shared/brand';

const blue = 'var(--vscode-charts-blue, #3987e5)';
const green = 'var(--vscode-gitDecoration-addedResourceForeground, #3fb950)';
const yellow = 'var(--vscode-gitDecoration-modifiedResourceForeground, #d29922)';
const red = 'var(--vscode-gitDecoration-deletedResourceForeground, #f85149)';
const purple = 'var(--vscode-charts-purple, #9085e9)';
const border = 'var(--vscode-widget-border, rgba(128,128,128,.3))';

export const styles = `${brandStyles}* { box-sizing: border-box; }
body { margin: 0; padding: 0; color: var(--vscode-sideBar-foreground, var(--vscode-foreground)); font: var(--vscode-font-size) var(--vscode-font-family); }
main { padding: 6px 8px 12px; }
button { font: inherit; color: inherit; background: none; border: 0; padding: 0; cursor: pointer; text-align: left; }
button:focus-visible, summary:focus-visible { outline: 1px solid var(--vscode-focusBorder); outline-offset: -1px; }
.muted { color: var(--vscode-descriptionForeground); }
.added { color: ${green}; } .removed { color: ${red}; }
.graph { display: flex; align-items: center; gap: 11px; width: 100%; margin-bottom: 8px; padding: 11px 12px; border-radius: 10px;
  color: var(--on-brand); background: linear-gradient(120deg, var(--brand-hover), var(--brand-strong) 55%, var(--brand));
  box-shadow: 0 3px 10px color-mix(in srgb, var(--brand) 45%, transparent); }
.graph:hover { filter: brightness(1.15); }
.graph > span:not(.arrow) { flex: 1; min-width: 0; }
.graph b, .graph small { display: block; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.graph b { font-size: 1.12em; } .graph small { font-size: .86em; opacity: .85; }
.graph .arrow { font-size: 1.35em; }
.graph svg.icon { flex: none; width: 30px; height: 30px; margin: 0; fill: currentColor; }
.graph svg.icon path { fill: none; stroke: currentColor; stroke-width: 1.8; }
.card { border-radius: 10px; padding: 10px 11px; border: 1px solid color-mix(in srgb, var(--brand) 55%, transparent);
  background: linear-gradient(135deg, color-mix(in srgb, var(--brand) 24%, transparent), color-mix(in srgb, var(--brand) 6%, transparent)); }
h1 { margin: 0 0 2px; font-size: 1.15em; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
svg { display: block; width: 100%; max-width: 420px; margin-top: 6px; }
svg path { fill: none; stroke-width: 2; }
svg path.base { stroke: var(--vscode-descriptionForeground); } svg circle.base { fill: var(--vscode-descriptionForeground); }
svg path.own { stroke: var(--brand-text); } svg circle.own { fill: var(--brand-text); }
svg circle.head { fill: none; stroke: var(--vscode-foreground); stroke-width: 1.5; }
svg text { fill: var(--vscode-foreground); font-size: 12px; } svg text.muted { fill: var(--vscode-descriptionForeground); }
.buttons { display: flex; gap: 6px; margin-top: 8px; }
.buttons button { flex: 1; text-align: center; padding: 4px 6px; border-radius: 5px; background: var(--vscode-button-secondaryBackground); color: var(--vscode-button-secondaryForeground); }
.buttons button.primary { background: var(--brand-strong); color: var(--on-brand); }
.buttons button.primary:hover { background: var(--brand-hover); }
.card .buttons button { background: color-mix(in srgb, var(--vscode-foreground) 10%, transparent); color: var(--vscode-foreground); border: 1px solid color-mix(in srgb, var(--vscode-foreground) 25%, transparent); }
.card .buttons button:hover { background: color-mix(in srgb, var(--vscode-foreground) 18%, transparent); }
.warning { display: block; width: 100%; margin-top: 8px; padding: 6px 9px; border-radius: 6px; border: 1px solid var(--vscode-editorWarning-foreground); }
.stats { display: flex; gap: 6px; margin-top: 8px; }
.stats div { flex: 1; text-align: center; padding: 6px 2px; border-radius: 8px; border: 1px solid ${border}; background: var(--vscode-editorWidget-background); font-size: .92em; }
.stats b { display: block; font-size: 1.55em; }
.stats .changed b { color: ${yellow}; } .stats .ahead b { color: var(--brand-text); } .stats .behind b { color: ${blue}; }
.stats .behind, .row .behind { color: inherit; } .row .behind { color: ${yellow}; }
.section { margin-top: 8px; border-radius: 8px; border: 1px solid ${border}; border-left: 3px solid var(--accent); background: var(--vscode-editorWidget-background); }
.changes { --accent: ${yellow}; } .commits { --accent: var(--brand); } .incoming { --accent: ${blue}; }
.activity { --accent: var(--brand); } .branches { --accent: ${purple}; } .stashes { --accent: var(--vscode-charts-orange, #d18616); }
summary { display: flex; align-items: center; gap: 6px; padding: 7px 9px; cursor: pointer; list-style: none; font-size: .86em; font-weight: 700; text-transform: uppercase; letter-spacing: .6px; white-space: nowrap; }
summary::before { content: '▸'; color: var(--vscode-descriptionForeground); }
details[open] > summary::before { content: '▾'; }
.peek { margin-left: auto; overflow: hidden; text-overflow: ellipsis; font-weight: 400; letter-spacing: 0; text-transform: none; color: var(--vscode-descriptionForeground); }
/* A long list scrolls inside its own box instead of pushing the others away. */
.list { max-height: 220px; overflow-y: auto; padding: 0 3px 4px; }
.row { display: flex; align-items: center; gap: 7px; width: 100%; min-height: 23px; padding: 1px 6px; border-radius: 4px; white-space: nowrap; }
.row:hover { background: var(--vscode-list-hoverBackground); }
.row[aria-current] .text { font-weight: 700; }
.text { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; }
.row .muted { font-size: .9em; } .row .text .muted { margin-left: 3px; }
.status { width: 11px; flex: none; text-align: center; font-weight: 700; color: ${yellow}; }
.status.sA, .status.sU { color: ${green}; } .status.sD, .status.sconflict { color: ${red}; }
.chip { flex: none; width: 52px; text-align: center; border-radius: 4px; font-size: 10px; font-weight: 700; line-height: 15px; color: #fff; }
.feat { background: #2a6fc4; } .fix { background: #c04f21; } .docs { background: #157a56; } .refactor { background: #966800; }
.test { background: #b5436c; } .merge { background: #6d62c4; } .other { background: #5f5f5f; }
.link { display: block; padding: 4px 9px 7px; color: var(--brand-text); }
.row .link { padding: 0 3px; }
.section > .buttons { margin: 0; padding: 4px 8px 8px; }
.empty { padding: 2px 6px 4px; color: var(--vscode-descriptionForeground); }
.bars { display: flex; align-items: flex-end; gap: 3px; height: 48px; padding: 0 6px; }
.bars i { flex: 1; border-radius: 3px 3px 0 0; background: var(--brand); }
.bars i.none { opacity: .25; }
.axis { display: flex; justify-content: space-between; padding: 3px 6px 0; font-size: .86em; }
`;
