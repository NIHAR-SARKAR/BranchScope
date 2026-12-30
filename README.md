# BranchScope

> A modern, high-performance Git commit graph visualization for VS Code.
>
> An independent, open-source alternative for people who miss an actively maintained Git graph.

<p align="center">
  <img src="https://nihar-sarkar.gallery.vsassets.io/_apis/public/gallery/publisher/NIHAR-SARKAR/extension/branchscope/latest/assetbyname/Microsoft.VisualStudio.Services.Icons.Default" width="80" alt="BranchScope logo">
</p>

---

## 🎬 See It in Action

[![BranchScope in action: the side bar dashboard, browsing, searching and filtering the whole history, blame, committing, interactive rebase, undo, resolving a conflict, bisect, recovering a lost commit, and patches](./media/demo.webp)](https://github.com/NIHAR-SARKAR/BranchScope/blob/main/media/demo.mp4)

*Recorded in VS Code with version 0.8 on a copy of [recharts](https://github.com/recharts/recharts), a project with over 5,600 commits. Waiting times are shortened. Click the picture for the sharper video with voice and music.*

---

## 📸 Screenshots

**The dashboard in the side bar, beside the commit graph**

![The BranchScope dashboard with its Open Commit Graph button, a map of the checked-out branch, changed files and recent commits, next to the commit graph](./docs/screenshots/dashboard.png)

| Commit details | Interactive rebase |
|---|---|
| ![A selected commit with its message, author and changed files beside the graph](./docs/screenshots/details.png) | ![The rebase editor with one commit reworded and another folded into it](./docs/screenshots/rebase.png) |
| **Search the whole history** | **Conflicts with real branch names** |
| ![A search for tooltip without dependabot, with 440 commits found](./docs/screenshots/search.png) | ![A merge conflict with a button to keep the side of either branch](./docs/screenshots/conflict.png) |

**Blame, colored by age**

![Blame notes beside a file, with the commit of a line and a link to the version before it](./docs/screenshots/blame.png)

*Click a picture to see it full size.*

---

## ⚖️ BranchScope and VS Code's Built-in Git

VS Code's own Git support is good at everyday staging and syncing, and BranchScope works beside it: both use the same repository and the same staging area. BranchScope is for finding things in the history, and for changing it safely.

**What BranchScope adds**

| | BranchScope | Built-in Git |
|---|---|---|
| **Search commits** by message, author, file, or changed code | ✅ In the whole history | – |
| **Filter** by author, date, branch, or label | ✅ | By branch |
| **Interactive rebase**, reword, combine, drop | ✅ In a clear editor | Undo or amend the last commit |
| **Undo** a rebase, reset, or drop | ✅ One click, keeps uncommitted changes | – |
| **Reset and revert** from the graph | ✅ Several reverts at once | – |
| **Bisect, reflog, patches** | ✅ | – |
| **All files at an old commit** | ✅ Browse, compare, restore | – |
| **Blame** | ✅ Every line, colored by age, and the file before a change | One line at a time |
| **History of a file** | ✅ In the graph, also for folders | A list, for single files |
| **Graph** | ✅ Full tab with columns, zoom, stashes, and drag to merge | Compact list in the side bar |
| **Dialogs** | ✅ Show the exact Git command before it runs | – |

**Where the built-in Git is the better choice**

- Worktrees, cloning and creating repositories, and committing without hooks
- Staging single lines, and the merge editor; BranchScope opens both for you
- AI help, such as explaining changes
- Translations: BranchScope is in English only

If you mostly commit, pull, and push, the built-in Git is all you need. If you rebase, review older code, look for the cause of a bug, or work with many branches, BranchScope saves you the command line.

*Compared with VS Code 1.151 in December 2026.*

---

## ✨ Features

### 🧭 Dashboard in the Side Bar
- One **Open Commit Graph** button at the top leads to the whole history
- A small map shows how far your branch and the main branch have moved, next to what there is to commit, pull, and push
- Changed files, recent commits, activity, branches, and stashes, each in a section you can collapse; long lists scroll in place
- Commit, stash, publish, and sync without leaving the side bar; click a commit or a file to see it
- Drag the view into the Explorer or Source Control to have it next to your files

### 🌳 Interactive Commit Graph
- Fast canvas graph with bezier, straight, or angular lines, and lanes that stay put as more history loads
- Uncommitted changes and stashes shown right where they belong
- **Drag a branch label onto another** to merge or rebase
- Point at a commit in the graph to see which branches and tags contain it
- Resizable columns, zoom, muted merge commits, custom colors
- Refreshes automatically when the repository changes

### 📋 Commit Details
- Docked on the right or at the bottom, with files as a tree or a list
- Diffs in VS Code's own editor, for commits, stashes, uncommitted changes, and any two commits you compare
- Open a file as it was in a commit, or compare it with your working copy
- **Code review:** tick off files as you read them, and resume later
- Clickable links and issue numbers, emoji shortcodes, and basic Markdown in messages
- Signature status and annotated tag details

### ✍️ Commit & Resolve
- Stage, unstage, and commit right beside the graph, sharing the staging area with Source Control
- Amend, sign off, commit to a new branch, or commit and push in one step
- Stage single lines through VS Code's diff editor; discard or ignore single files
- Conflicts show **branch names** instead of "ours" and "theirs", with one click to keep a side or open the merge editor
- Recent messages at hand, and unfinished ones are kept

### 🕰️ Edit History
- **Interactive rebase** in a clear editor: reword, squash, fixup, edit, drop, and drag commits into order
- Combine neighbouring commits, reword any commit, or add staged changes to an older one
- **Undo** a reset, drop, amend, or rebase with one click, keeping your uncommitted changes
- Warns before commits that are already pushed are rewritten

### 🔍 Search & Filter
- Search the **whole history** by message, author, hash, branch, changed file, or **changed code**
- Combine terms: `login -test "exact words"`, or use a regular expression
- Filter by author, dates, commits in one branch but not in another, merges, or labels
- Collapse runs of plain commits to see the shape of the history
- Sidebar with branches, tags, and stashes; hide branches or define your own filters such as `feature/*`
- History of a folder, or of a single file, including renames

### 🔬 Investigate
- **Blame notes** in the editor, colored by age; go to the commit of a line, or to the file before that change
- **Browse all files** as they were at any commit, and open, compare, save, or restore them
- **Bisect:** answer Good or Bad a few times to find the commit that broke something
- **Reflog:** find commits lost in a reset or a deleted branch, and get them back
- Create **patches** and apply them, after a check that they fit

### ⚡ Git Operations
- **Commits:** checkout, create branch, add tag, merge, cherry-pick and revert (also several), reword, combine, reset, drop
- **Branches:** checkout, merge, rebase, rename, delete (also on the remote), push, pull, create pull request
- **Tags:** view, push, delete (also on the remote)
- **Stashes:** create, apply, pop, drop, turn into a branch
- **Uncommitted changes:** commit, stash, discard, delete untracked files after a preview
- **Remotes:** fetch, pull, push, add, edit, and remove remotes
- One dialog per action with all its options, showing the exact Git command before it runs
- Continue, skip, or abort when an operation stops on conflicts
- Actions that can lose work ask for confirmation first

### 🎨 Native VS Code Feel
- Follows your color theme and fonts, light or dark
- Supports workspaces with several repositories
- Tried with a repository of 120,000 commits and 2,800 branches and tags
- Works with the keyboard alone, and describes commits and controls to screen readers
- Sends no telemetry; author avatars are drawn locally from initials

---

## 📦 Installation

### From VS Code Marketplace
1. Open **Extensions** view (`Ctrl+Shift+X` / `Cmd+Shift+X`)
2. Search for **"BranchScope"**
3. Click **Install**

### From VSIX
```bash
# Download the latest .vsix from Releases
code --install-extension branchscope-x.x.x.vsix
```

### From Source
```bash
git clone https://github.com/NIHAR-SARKAR/BranchScope.git
cd BranchScope
npm install
npm run build
```

### Debugging in VS Code
1. Open the project in VS Code.
2. Press `F5` (or go to **Run → Start Debugging**) to launch the **Extension Development Host**.
3. The pre-launch task will run `npm run watch` and rebuild on file changes.
4. In the new VS Code window, open any Git repository and run **"BranchScope: Open Graph"**.
5. Set breakpoints in `src/extension.ts` or the webview code; they will be hit in the debug session.

---

## 🚀 Usage

### Open the Graph
- **Activity Bar:** Click the BranchScope icon, then **Open Commit Graph**, a commit, or the branch name
- **Command Palette:** `Ctrl+Shift+P` → "BranchScope: Open Graph"
- **Keyboard Shortcut:** `Ctrl+Alt+G` / `Cmd+Alt+G`
- **Source Control Panel:** Click the BranchScope icon in the SCM title bar

### Navigate the Graph
- **Click** a commit to view its details, **double-click** a commit or branch label to check it out
- **Ctrl/Cmd+click** a second commit to compare the two, or select more; **Shift+click** selects a range
- Click **Uncommitted changes** or the Commit button to stage and commit
- **Right-click** Fetch, Pull, or Push in the toolbar for their options
- **Right-click** commits, branches, tags, stashes, uncommitted changes, files, or the column header for all actions
- **Ctrl/Cmd+scroll** to zoom, **middle-drag** to pan a wide graph
- **Right-click** a file or folder in the Explorer for its history and blame, under **BranchScope**
- **⋯** in the toolbar has the tips from the first start, patches, earlier positions, columns, details position, zoom, and remotes

### Keyboard Shortcuts

| Keys | Action |
|------|--------|
| `Ctrl/Cmd+F` | Search; then `Enter` / `Shift+Enter` for the next / previous match |
| `Ctrl/Cmd+H` | Go to the checked-out commit |
| `Ctrl/Cmd+G` | Go to a commit by hash, branch, or tag |
| `Alt+←` / `→` | Previous / next visited commit |
| `Ctrl/Cmd+R` | Refresh |
| `Ctrl/Cmd+S`, `Ctrl/Cmd+Shift+S` | Next / previous stash |
| `↑` / `↓` | Commit above / below; also `Page Up` / `Page Down`, `Home` / `End` in the list |
| `Enter`, then `Esc` | From the list to the details of a commit, and back |
| `Shift+F10` or the menu key | Actions for the selected commit |
| `Ctrl/Cmd+↑` / `↓` | Child / parent on the same branch; add `Shift` for the other branch of a merge |
| `Ctrl/Cmd+Enter` | Commit, while writing the message; confirm a dialog |
| `P` `R` `S` `F` `E` `D` | Pick, reword, squash, fixup, edit, or drop the focused commit while preparing a rebase |
| `Alt+↑` / `↓` | Move the focused commit while preparing a rebase |
| `Esc` | Close the details, a dialog, the reflog, or the rebase editor |

---

## ⚙️ Settings

| Setting | Default | Description |
|---------|---------|-------------|
| `branchscope.defaultShowRemoteBranches` | `true` | Show remote branches when opening the graph. |
| `branchscope.dateFormat` | `"relative"` | Date format for commit timestamps. One of `relative`, `iso`, `short`. |
| `branchscope.graphStyle` | `"bezier"` | Branch line rendering style. One of `bezier`, `straight`, `angular`. |
| `branchscope.commitLimit` | `500` | Number of commits to load at a time. |
| `branchscope.zoomLevel` | `1` | Zoom level when opening the graph. |
| `branchscope.autoRefresh` | `true` | Update the graph automatically when the repository changes. |
| `branchscope.showTags` | `true` | Show tags, and commits that only tags refer to. |
| `branchscope.showStashes` | `true` | Show stashes in the graph. |
| `branchscope.showUncommittedChanges` | `true` | Show uncommitted changes as the first row of the graph. |
| `branchscope.showCurrentBranchOnly` | `false` | Show only the checked-out branch and its upstream when opening a repository. |
| `branchscope.loadMoreAutomatically` | `true` | Load more commits when scrolling to the end, instead of showing a button. |
| `branchscope.scrollToHead` | `false` | Scroll to the checked-out commit when opening a repository. |
| `branchscope.muteMergeCommits` | `true` | Show merge commits in a muted color. |
| `branchscope.muteUnreachableCommits` | `false` | Show commits that are not part of the checked-out branch in a muted color. |
| `branchscope.renderMarkdown` | `true` | Render bold, italic and `code` in commit messages. |
| `branchscope.renderEmoji` | `true` | Show emoji for shortcodes such as :bug: in commit messages. |
| `branchscope.onlyFollowFirstParent` | `false` | Follow only the first parent of merge commits. |
| `branchscope.includeReflogs` | `false` | Also show commits that only the reflog refers to, such as those lost in a reset. |
| `branchscope.useMailmap` | `true` | Use the repository's .mailmap file for author names. |
| `branchscope.fetchPrune` | `false` | When fetching, remove remote branches that no longer exist on the remote. |
| `branchscope.fetchPruneTags` | `false` | When fetching, remove local tags that do not exist on the remote. This also deletes tags you have not pushed. |
| `branchscope.openFilesBeside` | `true` | Open files and diffs next to the graph instead of on top of it. |
| `branchscope.showStatusBarItem` | `true` | Show a button in the status bar that opens the graph. |
| `branchscope.dateType` | `"author"` | Which date of a commit to show. One of `author`, `commit`. |
| `branchscope.commitOrder` | `"topo"` | Order of the commits. Parents always come after their children. One of `topo`, `date`, `author-date`. |
| `branchscope.graphColors` | `[]` | Colors of the branch lines, such as #2f81f7. Leave empty for the built-in palette. |
| `branchscope.issueLinks` | `[]` | Turns text in commit messages into links, e.g. `{ "pattern": "ABC-(\\d+)", "url": "https://issues.example.com/ABC-$1" }`. When empty, `#123` links to the issues of GitHub, GitLab and Bitbucket repositories. |
| `branchscope.branchPatterns` | `[]` | Quick filters for the branch list, e.g. `{ "name": "Features", "glob": "feature/*" }`. Names of remote branches start with the remote, as in `origin/feature/x`. |
| `branchscope.pullRequestUrl` | `""` | Address for creating pull requests on other hosts. `${repoUrl}` and `${branch}` are replaced, e.g. `${repoUrl}/compare/main...${branch}`. |

Open settings with `Ctrl+,` and search for **"BranchScope"**.

---


## 🛠️ Requirements

- **VS Code** 1.85.0 or later
- **Git** installed and available in your system PATH
- A **Git repository** opened in your workspace

---

## 🤝 Contributing

Contributions are welcome! Here's how to get started:

```bash
# 1. Fork and clone
git clone https://github.com/NIHAR-SARKAR/BranchScope.git
cd BranchScope

# 2. Install dependencies
npm install

# 3. Run tests
npm test

# 4. Start development
npm run watch
# Press F5 in VS Code to launch the Extension Development Host
# See README "Debugging in VS Code" section for details
```

### Development Guidelines
- Follow the existing **TypeScript strict mode** configuration
- Write **tests** for any new parser or layout logic
- Keep the **Canvas renderer** lean — no heavy DOM operations
- Ensure **VS Code theme compatibility** for all UI colors

### Reporting Issues
Found a bug or have a feature request? [Open an issue](https://github.com/NIHAR-SARKAR/BranchScope/issues) and include:
- VS Code version
- Git version (`git --version`)
- Steps to reproduce
- Screenshots (if applicable)

---

## 📋 Roadmap

- [ ] Merge conflict preview
- [ ] Overview of branches, worktrees, and submodules
- [ ] Export graph as PNG/SVG

---

## 📄 License

[MIT](LICENSE) © BranchScope Contributors

---

## 🙏 Acknowledgements

BranchScope was inspired by [Git Graph](https://github.com/mhutchie/vscode-git-graph) by Michael Hutchison, which has not had a release since 2021.

> **Note:** BranchScope is a completely independent implementation. It contains no code from Git Graph and is not affiliated with it.
