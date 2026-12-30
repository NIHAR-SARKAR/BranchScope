/**
 * The color of BranchScope, for main actions and highlights. `--brand-strong` is dark enough to
 * carry white text, and `--brand-text` is readable on the background of the theme.
 * High-contrast themes keep their own colors.
 */
export const brandStyles = `
:root { --brand: #229977; --brand-strong: #1b7a5f; --brand-hover: #17694f; --on-brand: #fff; --brand-text: #3dbd99; }
body.vscode-light { --brand-text: #17694f; }
body.vscode-high-contrast { --brand: var(--vscode-contrastActiveBorder); --brand-strong: var(--vscode-button-background); --brand-hover: var(--vscode-button-hoverBackground); --on-brand: var(--vscode-button-foreground); --brand-text: var(--vscode-textLink-foreground); }
`;
