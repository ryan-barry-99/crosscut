---
name: present
description: Prepare Crosscut diff links for the user's work or review findings. Open VS Code when asked, or share portable walkthrough links into a teammate's clone.
---

# present

Provide a clickable diff link and the absolute worktree path and branch by default. Run
`crosscut present` when the user asks to open the diff in VS Code.

`crosscut` ships with the Crosscut VS Code extension. `present` opens a diff in a VS Code window, so the user reviews in their editor instead of reading a diff you pasted. It goes to the window showing the repo; if none does, the window focused last adds the repo to its tree (marked *added*). In a folder with no git repo it presents a snapshot history instead (§2b). It cannot raise or focus a window, so **always say in chat what you opened**.

Use Crosscut 0.3.0 or later for the commands and links below.

## 0. Check it is there

```
command -v crosscut || echo missing
```

The extension installs it on startup. If it is missing, give source links and the absolute worktree path. The CLI can be installed from **Crosscut: Install 'crosscut' Command-Line Tool** in the Command Palette.

## 1. Session start: note where you began

If the session may end with commits the user will review, record the starting point **before your first commit**:

```
git rev-parse HEAD
```

Keep the sha in your working notes. It is the one thing that cannot be reconstructed reliably afterwards. If you forgot, recover it from `git reflog` (the entry just before your first commit this session) and state which sha you picked — never guess from `HEAD~N`.

## 2. Pick what to compare

| To show | Run |
|---|---|
| Everything this session committed | `crosscut present <start>..HEAD --title "<what it was for>"` |
| One commit | `crosscut present --commit <rev>` |
| A span including its first commit | `crosscut present <first>^..<last>` |
| The whole branch, against the branch it is stacked on (or main) | `crosscut present --branch` |
| Uncommitted edits only | `crosscut present --uncommitted` |
| The last N commits plus uncommitted edits | `crosscut present --last <n>` |
| Against the merge-base with some ref | `crosscut present --vs <rev>` |
| A pull request against the branch it targets, with its review comments (your pending review included) | `crosscut present --pr <n>` |
| Another branch's row instead of this worktree | add `--ref <branch>` (works with the mode flags above) |

Semantics that trip people up:

- `A..B` is **B compared directly with A**, and A itself is excluded. Your recorded `<start>` is the commit before your first, so `<start>..HEAD` is exactly your work.
- `A...B` compares B with the merge-base of A and B, as `git diff A...B` does.
- A span shows the **net** change, not commit by commit. It must be contiguous; you cannot skip commits in the middle.
- Mode flags (`--branch`, `--vs`, `--uncommitted`, `--last`, `--rebase`) pick a comparison for the row. If it differs from what the row shows, the diff opens as **its own row** under **Opened commits & PRs** and the user's row keeps its comparison; the same request again reuses that row. They never change what the user has open.
- A range or `--commit` also opens as its own row under **Opened commits & PRs**.
- **Submodules are included.** A checked-out submodule's changes between the two pointers the parent recorded appear as files under its path, in the same view, and specs like `lib/<sub>/<file>:12` work with `--mark`, `--only` and `--open`. It falls back to a pointer-only row when the submodule is not checked out in that worktree or its commits are not in the local submodule clone. The commit count in the row label covers the parent's commits only.
- Review comments render only on `--pr` and branch rows. A worktree row's right side is the working tree, so comments have nowhere to anchor.

Run it from inside the repo (any worktree of it). Prefer `--title` on ranges: the row label is otherwise the raw `sha..sha`.

## 2b. A folder with no git repo

Run plain `crosscut present` in it. Crosscut snapshots the folder into a history under `~/.cache/crosscut/shadow/` (the folder itself is never touched) and shows the step since the previous present: every file the first time, then only what changed. Nothing new since the last present shows the last step again.

- Only `--only`, `--mark`, `--open`, `--file` and `--title` apply; flags that need git are refused.
- Specs are relative to the folder; running from a subfolder of a folder already presented uses that folder.
- `node_modules`, `.venv`, `__pycache__` and the folder's own `.gitignore` entries are left out.
- Once the folder has `git init`, present uses the real repo.
- Present at each step you want the user to see: the history only has the states you presented.

## 3. Point at particular files and lines

Any form above takes a **spec**: a path relative to where you run it (a folder covers everything under it), optionally with the lines it is about **on the new side**: `path`, `path:12`, `path:12-30`.

| To show | Add |
|---|---|
| The full diff, these lines highlighted, scrolled to the first file | `--mark <spec> <spec> ...` |
| Only these files, their lines highlighted | `--only <spec> <spec> ...` |
| One file in its own side-by-side diff, at those lines | `--open <spec>` |
| The full view, scrolled to one file | `--file <spec>` |

- The multi-file view scrolls to a **file**, never to a line: it cannot land reliably on a line range. Only the single-file diff jumps to lines. So `--open`, and `--only` naming exactly one file with lines, go to the single-file diff; every other form lands on the first file's header, with all requested lines highlighted.
- In the single-file diff a short range is centred; one taller than the screen is pinned to the top so its start is never cut off.
- Put a range **before** `--only` / `--mark`: they take every argument up to the next flag, and error if they swallow one.
- `--mark` and `--only` exclude each other; `--open` stands alone.
- Every path must be changed in that comparison, or `present` fails listing the ones that aren't. Check your comparison before blaming the path.
- Line numbers are the **new** side's. Take them from the file at the diff's tip, not from the base.
- Each present replaces the previous highlights.

## 4. Links

Use the same comparison you would give `crosscut present`. Pin a committed walkthrough to
the full base and head SHAs so the comparison survives branch movement.

| Where the link goes | Use |
|---|---|
| A local chat reply | `crosscut link --chat ... [--text <label>]` |
| The terminal, or a Markdown file for the same machine | `crosscut link ... --text <label>` |
| A teammate's clone, via an issue or PR | `crosscut link --portable BASE_SHA..HEAD_SHA [--open <path>:<lines>]` |

Local chat links use a `.crosscut-link` file in the local Crosscut cache. Paste the emitted
Markdown and include the worktree path. With `--chat`, the label defaults to the target path
and line range.

For a walkthrough meant for teammates, run from the repository root with the verified
comparison base and pushed head. Put each token in its own text block alongside a browser
link. With Crosscut 0.3.0 or later, reviewers copy the token and press **Ctrl+V** (**Cmd+V**
on macOS) in the Crosscut view or choose **Paste Walkthrough Link** in its toolbar.
**Crosscut: Open Walkthrough Link…** in the Command Palette also accepts the token.
Add `--remote <name>` when sharing a repository whose remote is named something other than
`origin`.

## 5. Presenting review findings: the standard format

After any code review you report, deliver the findings in exactly this shape, **every time**. The user relies on it being the same.

**First, pick the comparison the review used** and reuse it for every command below:

- Findings staged as a pending review on a PR: `--pr <n>`. Present *after* staging, so the staged comments draw inline, marked *(pending)*, which is what Submit would post.
- The user's own branch: `--branch`.
- A session's work: `<start>..HEAD`.

**Then, in one go:**

1. **Link the full diff** with `crosscut link --chat <comparison> --mark <spec per finding, in table order> --text "Open the full diff"`.
2. **Link each finding** to its lines with `crosscut link --chat <comparison> --open <path>:<start>-<end>`.
3. If the user asked to open the diff, run `crosscut present <comparison> --mark <same specs>`.

**Then write this, and only this, above your summary:**

> [Open the full diff](...) in VS Code, with findings highlighted.
>
> | # | Severity | Finding | Where |
> |---|---|---|---|
> | 1 | high | <one-line claim> | [src/a.ts:40-52](...) |
> | 2 | low | <one-line claim> | [src/b.ts:7](...) |

- Order by severity, blocking first, the same order as your summary's numbered list.
- `Finding` is the one-line claim, never the mechanism. The detail goes in the summary or the staged comment.
- Every cell stands alone: no "same", no ditto, no blank cell meaning "as above".
- A finding with no line (a missing doc, a cross-file concern) still gets a row: `Where` says what it is about in plain text (`docs/, not in this diff`) and has no link.
- If Crosscut cannot open the diff, report the error and include the available links and worktree.

## 6. Report it

`present` prints `opened N files, <comparison>` (or `opened N files of M` with `--only`) and exits 0. Then tell the user in one line what is open and where, e.g. "Opened your session's 3 commits (12 files) in VS Code under *Opened commits & PRs* as 'Session: retry backoff fix'." If the repo was not already in a window, say which window it went to may be one they are not looking at: it is the window showing the repo, else the one focused last.

Exit 2 means it failed, with the reason on stderr. The common reasons:

- `no VS Code window with the Crosscut extension is open`: no window is running the extension, or none has reloaded since it was installed. Say so; do not retry in a loop. (On 0.2.1 the message is `no VS Code window with the Crosscut view is showing <repo>`: the repo must be open in a window there.)
- `#<n> is not under Open pull requests`: the PR is closed, or its branch is not fetched. `git fetch origin <branch>`, then retry once.
- `no row for <ref>`: that branch is not fetched or not in the tree.
- `not changed in <comparison>: <paths>`: a spec names a file that comparison does not touch.
- `... cannot be combined`, or `is not in a git repository, so --<flag> cannot apply`: fix the flags.

A clicked link reports the same failures as a VS Code warning instead.

## Without VS Code

These print to stdout and touch nothing, so they are safe to use mid-task:

- `crosscut base [<tip>]` prints `<base>\t<merge-base sha>[\tstacked]`, the branch `<tip>` is stacked on, else the base branch. Use it before diffing, describing, or opening a PR for a branch instead of assuming `main`.
- `crosscut rebase-preview <onto> [<tip>] [--json]` replays the commits in memory and lists each file that would conflict, with the commits responsible. It exits 1 if a rebase would conflict and 0 if it is clean. Committed work only. Run it before proposing or starting a rebase or restack, and quote the conflicted files to the user. `crosscut present --rebase <onto>` shows the same result in the editor, markers included.

## Don't

- Commit, stash, or amend just so there is something to present. Use `--uncommitted` or `--last` for work in progress, or plain `present` in a folder with no repo.
- Paste the diff into chat as well. The point is that it is in their editor.
- Share a local `--chat` link as a team walkthrough. Use the portable format for teammates' clones.
