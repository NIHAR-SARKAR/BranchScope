# Plan: TortoiseGit features for BranchScope

Status: **approved. Releases 0.5 and 0.6 are built; 0.7 is next.**
Date: 2026-12-29. Based on BranchScope 0.4.0 and the TortoiseGit manual (2.18; the newest release is 2.19.3).

**How to review:** read section 1, answer the questions in section 2, then change any `[x]` to `[ ]` in section 4 for a feature you don't want (or the other way round). Everything else is explanation.

---

## 1. Summary

TortoiseGit is a set of Windows dialogs around Git. BranchScope already covers most of its *log* window. The big things it lacks are:

1. **Committing:** you cannot commit from BranchScope at all.
2. **Editing history:** no interactive rebase, squash or reword, and only one commit can be acted on at a time.
3. **Investigating:** search covers only loaded commits, and there is no blame, bisect, reflog, or view of the files at a commit.
4. **Options:** Push, merge and similar actions ask a chain of small questions. TortoiseGit shows all options in one dialog.

I propose four releases, each usable on its own:

| Release | Theme | Main features |
|---|---|---|
| **0.5** | Commit and resolve | Commit panel, conflict list, option dialogs, selecting several commits |
| **0.6** | Edit history | Interactive rebase, squash, reword, fixup, undo |
| **0.7** | Investigate | Full search and filters, blame, files at a commit, bisect, reflog, patches |
| **0.8** | Manage | Sync view, branch manager, worktrees, submodules, statistics, export |

About a third of TortoiseGit is left out, because VS Code already does it or because it only makes sense in Windows Explorer (section 5).

**License:** TortoiseGit is GPL and BranchScope is MIT. We may rebuild its *features*, but must not copy its code, icons, or manual text. This plan was made from the public manual only.

---

## 2. Questions for you

Each has a recommended answer. If you just say "go", I use those.

| # | Question | Recommended | Alternative |
|---|---|---|---|
| Q1 | Where does committing happen? | A commit panel in BranchScope that shares Git's staging area with VS Code's Source Control, so both always show the same | Leave committing to Source Control |
| Q2 | How do option dialogs look? | One modern dialog inside the graph, with all options and a preview of the Git command | Keep VS Code's step-by-step prompts |
| Q3 | What happens after clicking the second commit with Ctrl/Shift? | Commits become selected; two selected commits still show the comparison, as today | Keep today's behaviour, with no multi-select |
| Q4 | Profile pictures from Gravatar? | No. It sends a hash of every author's email to another company | Optional setting, off by default |
| Q5 | Order of releases? | 0.5 → 0.6 → 0.7 → 0.8 | Tell me what you need first |

---

## 3. User interface

TortoiseGit opens a separate window for each task. In VS Code everything stays in one tab: the graph remains in the middle, and tasks open in the details panel or in a dialog above the graph.

**Commit panel** (opens when you click "Uncommitted changes"):

```
┌ Uncommitted changes ─────────────── ⊟ ✕ ┐
│ ┌─────────────────────────────────────┐ │
│ │ Fix login timeout                   │ │  ← message, with a length hint
│ └─────────────────────────────────────┘ │
│ 🕘 Recent messages   ☐ Amend  ☐ Sign-off │
│ ☐ New branch: [____________]            │
│ [ Commit ▾ ]   Commit & push / & new    │
│                                         │
│ ⚠ Conflicts 1                           │
│   login.ts        Ours · Theirs · Merge │
│ ☑ Staged 2                              │
│   ☑ M form.ts                  +12 −3   │
│ ☐ Changes 3                             │
│   ☐ M style.css                 +1 −1   │
│   ☐ U notes.txt                         │
└─────────────────────────────────────────┘
```

**Interactive rebase** (replaces the graph while editing):

```
┌ Rebase 4 commits of feature/login onto main ─────────┐
│ ⠿ [Pick   ▾] a1b2c3 Add login form                   │  drag to reorder
│ ⠿ [Squash ▾] d4e5f6 Fix typo                         │  P S F R E D keys
│ ⠿ [Reword ▾] 778899 Validate email                   │
│ ⠿ [Drop   ▾] aabbcc Debug output                     │
│                              [Cancel] [Start rebase] │
└──────────────────────────────────────────────────────┘
```

**Option dialog** (example: push):

```
┌ Push ─────────────────────────────────┐
│ Branch  feature/login → origin / [..] │
│ ☐ Push tags      ☑ Set upstream       │
│ ☐ Force (safe: stops if others pushed)│
│ git push --set-upstream origin …      │
│                     [Cancel]  [Push]  │
└───────────────────────────────────────┘
```

**Other changes**
- **Toolbar:** *Commit* button with the number of changes; *Filter* button next to the search field (dates, author, branch, no merges).
- **Sidebar:** new sections for worktrees and submodules. Bisect shows as a banner, like merge conflicts do today.
- **Explorer and editor:** a *BranchScope* submenu with file history, blame, compare, ignore, and similar.

---

## 4. Features to build

Size: **S** small, **M** medium, **L** large. "Today" is what 0.4.0 can do.

### Release 0.5: commit and resolve (built)

| Build | Feature | Today | How it works in VS Code | Size |
|---|---|---|---|---|
| [x] | Select several commits | Two, to compare | Ctrl+click adds, Shift+click selects a range | M |
| [x] | Option dialogs | Step-by-step prompts | One dialog component for push, pull, fetch, merge, branch, tag, stash, reset | L |
| [x] | Commit panel | Opens Source Control | Checkboxes stage and unstage files; Ctrl+Enter commits | L |
| [x] | Commit options | – | Amend, sign-off, commit to a new branch, commit & push, author and date | M |
| [x] | Recent messages | – | Stored per repository on your computer | S |
| [x] | Commit parts of a file | – | Opens VS Code's own diff, which can stage selected lines | S |
| [x] | Discard, delete or ignore single files | All files at once | Menu on each file; ignore by name, extension or folder | M |
| [x] | Conflict list | Banner with a count | Take ours / theirs / open merge editor / mark resolved, with real branch names, because the two sides are swapped during a rebase | M |
| [x] | More merge options | Normal, no fast-forward | Squash, no commit, fast-forward only, own message | S |
| [x] | More push and pull options | Safe force only | Push tags, pull with rebase, choose remote | S |
| [x] | Clean up with preview | Deletes untracked files | Lists the files first; can include ignored files; uses the recycle bin | S |
| [ ] | Change lists | – | Named groups of changed files. Stashes and branches usually do this better | M |

### Release 0.6: edit history (built)

| Build | Feature | Today | How it works in VS Code | Size |
|---|---|---|---|---|
| [x] | Interactive rebase | Plain rebase | The editor from section 3: pick, squash, fixup, reword, edit, drop, reorder | L |
| [x] | Combine commits | – | Select neighbouring commits, then *Combine into One* | M |
| [x] | Change a commit message | – | *Reword* on any commit of the current branch | S |
| [x] | Cherry-pick or revert several | One at a time | Uses the selection, oldest first for cherry-pick, newest first for revert | S |
| [x] | Fix up an older commit | – | *Add staged changes to this commit* | M |
| [x] | Rebase options | – | Stash and restore local changes automatically, move other branches along | S |
| [x] | **Undo** (not in TortoiseGit) | – | Before a rewrite or reset, the old position is remembered, and *Undo* goes back to it | M |

Rebasing across merge commits is refused at first with a clear message. TortoiseGit's manual also warns that reordering is unreliable there.

### Release 0.7: investigate

| Build | Feature | Today | How it works in VS Code | Size |
|---|---|---|---|---|
| [x] | Search all history | Loaded commits only | Git searches everything; results load as you go | M |
| [x] | Better search terms | Plain text | `Alice -Bob "exact words"`, regular expressions, several fields at once, changed code | M |
| [x] | Filters | Branches | Date range, author, no merges, only labelled commits, *A..B* between two branches | M |
| [x] | Collapse runs of commits | – | Hides the commits between branch points; click to expand | L |
| [x] | Blame | – | Notes beside the lines in the normal editor, colored by age; click opens the commit; *blame before this change* | L |
| [x] | Files at a commit | One changed file | Tree of the whole repository at any commit: open, compare, blame, save, restore | M |
| [x] | History of a folder | Files only | Same view as file history | S |
| [x] | Restore a file from a commit | – | To this commit or to the one before | S |
| [x] | Show all changes as text | Per file | One read-only diff document per commit or comparison | S |
| [x] | Patches | – | Create from selected commits or uncommitted changes; apply with a check first | M |
| [x] | Bisect | – | Start from two commits; Good / Bad / Skip in the banner, marks in the graph | M |
| [x] | Reflog | Lost commits can be shown | List of earlier positions, with *create branch here* to rescue work | S |
| [x] | Move through visited commits | – | Alt+Left / Alt+Right, and go to a pasted hash | S |
| [ ] | Commit notes | – | Rarely used, and not pushed by default | S |

### Release 0.8: manage

| Build | Feature | Today | How it works in VS Code | Size |
|---|---|---|---|---|
| [x] | Sync view | Ahead/behind counts | Lists the commits to pull and to push, with fetch, pull and push beside them | M |
| [x] | Branch manager | Sidebar | Table with last commit, author, date, upstream; delete several, find merged branches, set upstream | M |
| [x] | Delete several remote tags | One at a time | Same table, for tags | S |
| [x] | Worktrees | – | List, create, open in a new window, lock, remove | M |
| [x] | Submodules | – | List with status, update, sync, add, open; show which commits a change brings | M |
| [x] | Statistics | – | Commits per author and over time, for the current filter | M |
| [x] | Export a commit as zip | – | *Export as Zip* on commits, branches, and tags | S |
| [x] | Issue numbers when committing | Links in messages | Optional field in the commit panel, and a warning when it is empty | S |
| [x] | Signed commits and tags | Shows signatures | Uses your Git configuration, with a checkbox | S |
| [x] | Overview graph | – | Only branch points and labelled commits: reuses *collapse* from 0.7 | M |
| [ ] | Git LFS locks | – | Needs Git LFS and a server that supports it; useful for teams with large binary files | M |

---

## 5. Left out, and why

**VS Code already does it well**

| TortoiseGit | Instead |
|---|---|
| TortoiseGitMerge, unified diff viewer | Built-in diff and three-way merge editors; BranchScope opens them |
| Image diff | Built-in image preview; I will check that our diffs open in it |
| Icon overlays | File colors and letters in the Explorer |
| Create and clone repositories | *Git: Initialize* and *Git: Clone*; the empty graph will get buttons for both |
| Rename, delete and add files | The Explorer |
| Exporting settings | Settings Sync |
| Spell checker | Existing extensions |

**Does not fit an extension**

| TortoiseGit | Reason |
|---|---|
| Windows Explorer menus, dragging files with the right button | An extension cannot add these |
| PuTTY and key management | Git's own credentials and SSH are used |
| GitWCRev, COM interface, issue tracker plugins | Windows-only programs |
| Command line automation | VS Code commands replace it |

**Not worth it**

| TortoiseGit | Reason |
|---|---|
| Git daemon | Opens your repository to the network without a login |
| SVN dcommit | Few people still need it |
| Sending patches by email | Pull requests and patch files cover it |
| Own hook scripts | Git has hooks, and running commands from settings is a security risk |
| Translations | Possible later, once the texts stop changing |

---

## 6. Ideas beyond TortoiseGit

Not part of the releases above unless you tick them.

| Build | Idea | Benefit | Size |
|---|---|---|---|
| [ ] | Conflict check before merging | Says which files would conflict without touching anything | M |
| [ ] | Command log | Shows every Git command BranchScope ran, for learning and bug reports | S |
| [ ] | Pull request status in the graph | Open / merged / checks beside the branch label, through VS Code's GitHub sign-in | L |
| [ ] | Save graph as an image | For documentation (already on the README roadmap) | M |
| [ ] | Command palette for the graph | Type to run any action on the selected commit | S |

My picks are the **command log** and the **conflict check**: both make the risky features in this plan safer.

---

## 7. How it will be built

- **Structure:** today all Git flows are in `src/operations.ts` (about 600 lines) and all Git calls in `src/git/gitClient.ts` (about 600 lines). Both would double, so 0.5 starts by splitting them by topic (commit, history, remotes, and so on) without changing behaviour.
- **Rebase:** Git runs it, not our own code. BranchScope only prepares the list of steps, so *Continue* and *Abort* also work from a terminal.
- **Staging lines and the merge editor:** done through commands of VS Code's Git extension. I will test this first; if it does not work reliably, the button opens Source Control instead.
- **Old versions:** VS Code 1.85 stays the minimum. Options that need a newer Git are hidden when yours is too old.
- **Speed:** blame, statistics, and full search run only on request and can be cancelled.

**Safety rules**
1. Anything that can lose work asks first and says what will be lost.
2. Rewriting commits that are already pushed gives an extra warning.
3. Forced pushes always use the safe variant that stops if someone else has pushed.
4. Deleted files go to the recycle bin where the system has one.
5. BranchScope commits or pushes only when the user clicks the button.

**Checks for every release:** automated tests on throwaway repositories for each Git action, including conflicts and aborting; a run in a real VS Code window in dark and light themes; an installation test of the finished package.

**Still open from 0.4.0,** to be checked during 0.5: a real server with a login, several repositories in one window, macOS and Linux.

---

## 8. Main risks

| Risk | Plan |
|---|---|
| History editing damages someone's work | Undo from the start of 0.6, plus tests that abort halfway |
| Too many buttons, like TortoiseGit's long menus | Show only what applies; rare actions go in submenus |
| Commit panel and Source Control disagree | Both use Git's staging area, with no separate list |
| Scope is large | Four releases; you can stop or reorder after any of them |

---

## 9. After you approve

I start with 0.5 in this order: split the code → multi-select and dialogs → commit panel → conflicts → remaining options. You get an installable `branchscope-0.5.0.vsix` to try before I start 0.6.

I will not commit, push, or publish anything; that stays with you.
