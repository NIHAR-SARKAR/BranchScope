// Runs inside VS Code, where the packaged extension is installed.
const assert = require('assert');
const vscode = require('vscode');

exports.run = async () => {
  const { name, publisher, version } = require('../../package.json');
  const extension = vscode.extensions.getExtension(`${publisher}.${name}`);
  assert(extension, 'The extension is not installed.');
  assert.strictEqual(extension.packageJSON.version, version);
  await extension.activate();

  const registered = new Set(await vscode.commands.getCommands(true));
  const missing = extension.packageJSON.contributes.commands.map((c) => c.command).filter((c) => !registered.has(c));
  assert.deepStrictEqual(missing, [], 'Commands without an implementation.');

  await vscode.commands.executeCommand('branchscope.open');
  const isOpen = () => vscode.window.tabGroups.all.some((group) => group.tabs.some((tab) => tab.label === 'BranchScope'));
  for (let i = 0; i < 100 && !isOpen(); i++) await new Promise((resolve) => setTimeout(resolve, 100));
  assert(isOpen(), 'The graph did not open.');
  console.log(`BranchScope ${version} works in VS Code ${vscode.version}.`);
};
