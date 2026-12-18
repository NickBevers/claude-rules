---
name: ui-review-board
description: Run a visual UI review round for an app. Capture every screen and state of the running app (Android over adb, a web app in a browser, or a TV or other app that draws its own frames), load the screenshots into a local review board where the person circles issues and pins numbered comments, then turn their marks into one numbered issue list and ask what to do with it: implement the fixes, make a zip to share, or write a prompt file for another agent. Use when someone wants a "UI tweak round", "UI review", "screenshot every screen", "let me mark up the screens", "find all the small UI issues" or "polish pass" on an app.
---

# UI review board

One round gives one list of every small UI issue the person sees. You capture
the screens. They mark them up in a browser. You read their marks back as a
numbered list. Then you ask what they want done with it.

`$SKILL` is this skill's folder, such as `~/.claude/skills/ui-review-board`.
Before the first web capture, run `bun install` in `$SKILL/scripts` (it
installs Playwright), and `bunx playwright install chromium` if no browser is
found. Use the scripts as they are, so every agent makes the same board.

Read only the reference you need, when you need it:

| Reference | Read it for |
|---|---|
| `references/web.md` | A web capture: inventory format, run modes, login, capture rules |
| `references/android.md` | A capture on an Android phone or emulator |
| `references/frames.md` | A TV, embedded or game app that draws its own frames |
| `references/board.md` | What to tell the person when the board opens |
| `references/review.md` | Reading the marks back, fixing, the fix prompt, the agent prompt |
| `fix-prompt-template.md` | The shape of a fix prompt to share |

## Fast path: a repeat web round costs no tokens

When the workspace already has a `captures.json`, a repeat round needs no
model. The person can run it themselves:

```sh
$SKILL/scripts/ui-review <project-dir or url> [--mode NAME] [--open]
```

It prepares the app with the saved mode, captures everything, and prints one
summary line plus any failures. `--open` then serves the board and opens it.
When you run a round yourself, use the same command, run it once in the
foreground or background, and do not poll. Read files only when it reports a
failure. Do not read the scripts' source to run a round.

## 0. The workspace

Each project keeps its setup in one workspace:

- **A local project:** `<repo>/.ui-review/`, ignored by git through its own
  `.gitignore`. Don't edit the project's `.gitignore`.
- **A site reviewed by its URL only:** `~/Documents/ui-reviews/<host>/`.

`node web.mjs workspace <repo or url>` prints and creates it. It holds
`project.md` (the scope answers and how to reach the app), `captures.json`
(the inventory) and `rounds/<date>/` (shots, review, issues and outputs).

- **If it exists**, read `project.md` and `captures.json`. Don't ask the
  scope questions again. Show the saved answers in one short message and ask
  only what changed. Then run the fast path.
- **If not**, do steps 1 and 2, then write `project.md` and `captures.json`.
- Keep `project.md` current when the person corrects something.

## 1. Agree on the scope

Settle these before touching a device, one question at a time:

- **Which build.** Usually main plus the PRs the person wants included. Say
  which commits it contains.
- **Which device.** A browser, an Android phone or emulator, or the app's own
  renderer.
- **How the app runs** (local web projects). The person decides: the app as
  it already runs, a production build (much faster to capture, not possible
  for every stack), or the skill starting and stopping it. Find the commands
  in the project and confirm them. They become modes in `captures.json`.
- **What not to trigger.** Payments, sending, deleting, playback, shared
  records. Prefer a row's own menu button over tapping the row.
- **Which screen sizes.** For web, usually desktop 1440 by 900 and phone 390
  by 844 at scale 2.

## 2. Make the inventory

For a web app, start with the draft:

```sh
node $SKILL/scripts/web.mjs discover <url> [project-dir]
```

It finds the pages from the sitemap or the links, keeps a few of each kind of
detail page, adds the phone menu when there is one, and writes
`captures.json` (or `captures.draft.json` next to an existing one). Then add
only what it cannot know: sheets, menus and dialogs opened by steps, filters,
states, and the run modes. See `references/web.md` for the format.

With a saved login, `discover` opens only the start page and lists its links
unvisited, because a link can act when an account visits it (approve,
export). Check those links before the first capture, since a capture opens
every URL. Prefer a test account for apps behind a login. On public sites it
follows links and skips paths that suggest an action.

Cover, for every main area: each top-level page in full, every filter or
segment value, each kind of detail page, every sheet, menu and dialog, states
(empty, error, long title, missing image) when they are safe to create, and
dark mode for key screens. For remote or keyboard apps, the focus on each
kind of element.

Number captures in one unbroken run. Renumber only before the board opens.

## 3. Capture

Follow the reference for the device: `references/web.md`,
`references/android.md` or `references/frames.md`. Steps never type or
submit, and never press a confirm button.

## 4. Open the board

```sh
python3 $SKILL/scripts/server.py "$REVIEW_DIR" --title "<App name>"   # in the background
```

Read the URL from its first line and open it for the person. Tell them how
the board works (`references/board.md`), what you captured, what you could
not capture and why, and the issues you noticed. The server exits and prints
`REVIEW SUBMITTED: <path>` when they press **Finish review**. That exit is
your signal for step 5. Don't poll.

## 5. Read the review back

Follow `references/review.md`. In short: run `report.py` and
`render_marks.py`, look at every marked image, save one numbered list as
`issues.md`, then ask what to do with it: implement the fixes (only with the
code), make a zip to share, or write a prompt file for another agent.

## 6. Clean up

- Stop a server you started if the person finished in chat.
- Restore what you changed on the device: theme, timeout, settings.
- Keep the round folder. The next round checks `issues.md` against it.
- For the zip option, make `<round>/<project>-fixes-<date>.zip` with
  `fix-prompt.md` and `attach/`, and reveal it.
