# Changelog

## 0.8.0

### Added
- A dashboard in the side bar: a map of the checked-out branch, what there is to commit, pull and push, and collapsible sections for changed files, recent commits, activity, branches and stashes. It updates by itself and can be moved into the Explorer or Source Control.
- Fetch, pull and push from the side bar or the Command Palette without opening the graph. It opens only for a question or a conflict.
- Four short tips on the first start. They are also in the ⋯ menu.
- The list of commits works with the keyboard: arrow keys, Page Up and Page Down, Home and End, Enter for the details, and Shift+F10 for the menu.
- Descriptions for screen readers for commits, branches, files and controls.

### Changed
- The menu of a commit is shorter: changes to the history and rarely used actions have submenus.
- Scrolling far back in a large repository needs far fewer waits.
- Branch labels, authors and muted commits are easier to read.
- Main buttons, check boxes and progress bars use BranchScope's own green. High-contrast themes keep their colors.
- New demo video and screenshots.

### Fixed
- A dialog of an action that was started elsewhere no longer waits unseen behind another tab.
- Files that another program creates, changes or deletes now show up in the graph and the side bar without a manual refresh.
- Turning off the `showTags` setting now hides the tag labels too.

## 0.7.0

### Added
- Search the whole history, not only the loaded commits, with the clock button in the search box.
- Search for changed code, in complete messages, or in everything at once. Combine words, exclude some with `-word`, use quotes for exact text, or a regular expression.
- Filter by author, dates, commits in one branch but not in another, without merges, or only labelled commits.
- Collapse runs of plain commits, to see how branches and merges fit together.
- Blame notes in the editor, colored by age. From a line you can go to its commit, or to the file as it was before that change.
- Browse all files as they were at a commit: open, compare, blame, save, or restore them.
- Restore a file to a commit, or to the one before it.
- History of a folder.
- Bisect: pick a commit that works and one that does not, and answer Good, Bad, or Skip until the commit that broke something is found.
- Earlier positions of branches (the reflog), with lost commits marked, to create a branch from them.
- Create a patch from commits or from uncommitted changes, and apply one as commits, as changes to the files, or in reverse. It is checked first.
- View all changes of a commit or a comparison as text.
- Go to a commit by its hash or name (Ctrl/Cmd+G), and back and forth between visited commits (Alt+Left/Right).

### Changed
- Search looks at everything by default, including branch and tag names.
- Comparing commits has a submenu of its own.
- "Show File History" is now "Show History", in a BranchScope submenu of the Explorer and the editor.
- Files opened from another file replace it, instead of opening one more column.

### Fixed
- Pictures and other files that are not text can be opened and compared at any commit.

## 0.6.0

### Added
- Interactive rebase in an editor of its own: pick, reword, squash, fixup, edit, drop, and reorder commits by dragging or with the keyboard.
- Combine several commits into one, and change the message of any commit on the current branch.
- Add staged changes to an older commit.
- Undo for everything that changes the history of a branch: reset, drop, amend, reword, combine, and rebase. Uncommitted changes are kept.
- Cherry-pick or revert several commits at once, without committing if you like, or with a note about the original commit.
- When rebasing, set uncommitted changes aside and restore them afterwards, and move other branches along (needs Git 2.38).
- A warning before commits that are already pushed are rewritten.
- The banner shows how far a rebase has come, and you can commit while it is stopped at a commit to edit.

### Changed
- Dropping a commit works with uncommitted changes, and can drop the newest commit.
- Actions in the menu of a commit appear only where they apply.

### Fixed
- A cherry-pick or revert of several commits was not recognized as being in progress between two commits.
- When a commit turned out to be empty, the message did not say what to do.
- In a narrow window, long branch names covered the date column.
- The commit panel could show files from an earlier commit for a moment when it was opened again.
- When ticking several files quickly, a tick could disappear for a moment.
- The logo was missing from the description on the Marketplace page.

## 0.5.0

### Added
- Commit panel: stage and unstage files, write the message, and commit without leaving the graph. Click "Uncommitted changes" or the new Commit button.
- Amend, sign-off, commit to a new branch, commit and push, and another author or date.
- Recent commit messages, and unfinished messages that survive a restart.
- Stage parts of a file in VS Code's diff editor.
- Discard, delete or ignore single files. Deleted files go to the recycle bin.
- Conflict list that names the two branches, to keep one side, open the merge editor, or mark files as resolved.
- Select several commits with Ctrl/Cmd+click and Shift+click.
- Dialogs with all options and a preview of the Git command for merge, push, pull, fetch, branch, tag, stash and reset.
- Squash merges, merges without a commit, fast-forward only, and your own merge message.
- Pull with rebase, push to another branch name, push all tags, and push a new tag right away.
- Preview before deleting untracked files, optionally with ignored ones.
- Commands "Commit..." and "Stash Changes...".

### Changed
- Shift+click selects a range of commits. Use Ctrl/Cmd+click to compare two commits that are not next to each other.
- The three reset actions are now one, with a choice in its dialog.
- Deleting untracked files uses the recycle bin and leaves other repositories inside the folder alone.
- Pulling asks how to combine the changes when Git has not been told.

### Fixed
- Merge commits were titled "Merge branch 'refs/heads/name'" instead of "Merge branch 'name'".
- A comparison could appear after something else had been selected.

## 0.4.0

### Added
- Redesigned interface: new toolbar, sidebar with branches, tags and stashes, and resizable columns.
- Uncommitted changes and stashes as rows of the graph.
- Drag a branch label onto another one to merge or rebase.
- Hover card with the branches and tags that contain a commit.
- Details on the right or at the bottom, files as a tree or list, committer, signature and tag details.
- Code reviews that remember which files you have looked at.
- Links, issue numbers, emoji and basic Markdown in commit messages.
- Drop commits, merge commits, push tags, delete branches and tags on the remote, create pull requests, manage remotes.
- Stash, discard and clean uncommitted changes; create a branch from a stash.
- View a file at a revision, or compare it with the working file.
- Keyboard shortcuts, a status bar button, and restoring the graph when VS Code restarts.
- Many new settings, including colors, commit order, issue links and branch filters.

### Changed
- Tag deletion can also delete the tag on the remote.

## 0.3.0

### Added
- Fetch, pull and push, with ahead/behind counts.
- Merge, rebase, rename and delete branches by right-clicking a branch label.
- Continue, skip or abort a merge, rebase, cherry-pick or revert that stopped on conflicts.
- Automatic refresh when the repository changes (`branchscope.autoRefresh`).
- Repository selector for workspaces with several repositories.
- File history from the Explorer and editor tab context menus.
- File search, and Enter / Shift+Enter to jump between matches.

### Changed
- Branch lanes and colors follow parent commits and stay the same as more history loads.
- Hiding a branch now removes its commits from the graph.
- File changes open in VS Code's diff editor.
- Double-clicking a commit asks what to check out instead of detaching HEAD right away.
- The keyboard shortcut is now `Ctrl+Alt+G` / `Cmd+Alt+G`; the old one clashed with Source Control.

### Fixed
- Endless loading at the end of the history.
- Graph disappearing when scrolling, and rows overlapping after the first page.
- Reset, stash drop, and tag deletion now ask for confirmation.
- Wrong author, date or files for messages containing `|` or several lines.
- Line counts always being zero, and merge commits showing no files.
- Annotated tags missing; stashes and `origin/HEAD` shown as commits and branches.
- Commit range comparison, creating branches and managing tags from the context menu.
- Date format, graph style, zoom and remote branch settings being ignored.
- Renamed files, non-English file names, and garbled characters in large diffs.
- "View on Remote" for SSH remotes; access tokens in remote URLs are no longer passed on.

## 0.2.0

- Activity Bar icon to open BranchScope graph.
- Improved canvas layout: branch/tag labels in a dedicated right gutter to reduce overlap.
- Narrower branch filter sidebar with search and show/hide all buttons.
- Canvas resize fixes for reliable rendering on open and after refresh.
- Refactored graph canvas to use viewport-sized rendering instead of full commit-height canvas.

## 0.1.1

- Commit range comparison (Shift+Click two commits).
- File history mode via command palette.
- Stash list with Apply/Pop/Drop operations.
- Tag management: Add and Delete tags.
- Canvas pan (middle-drag) and fit-to-width button.
- Enhanced context menu with tag and range options.

## 0.1.0

- Initial MVP release.
- Canvas-based interactive commit graph.
- Git operations via right-click context menu.
- Search, branch filtering, zoom, and virtual scrolling.
- VS Code theme integration.
