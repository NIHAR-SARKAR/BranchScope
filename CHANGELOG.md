# Changelog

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
