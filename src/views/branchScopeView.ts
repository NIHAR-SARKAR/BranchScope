import * as vscode from 'vscode';

export class BranchScopeLauncherProvider implements vscode.TreeDataProvider<LaunchItem> {
  getTreeItem(element: LaunchItem): vscode.TreeItem {
    return element;
  }

  getChildren(): LaunchItem[] {
    return [
      new LaunchItem('Open Graph', 'branchscope.open', '$(git-branch)'),
      new LaunchItem('Refresh', 'branchscope.refresh', '$(refresh)'),
      new LaunchItem('Show File History', 'branchscope.showFileHistory', '$(history)'),
      new LaunchItem('Open Settings', 'branchscope.openSettings', '$(gear)'),
    ];
  }
}

class LaunchItem extends vscode.TreeItem {
  constructor(label: string, command: string, icon: string) {
    super(label, vscode.TreeItemCollapsibleState.None);
    this.iconPath = new vscode.ThemeIcon(icon.replace('$(', '').replace(')', ''));
    this.command = {
      command,
      title: label,
    };
  }
}
