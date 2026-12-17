---
name: ui-review-board
description: Run a visual UI review round for an app. Capture every screen and state of the running app (Android over adb, a web app in a browser, or a TV or other app that draws its own frames), load the screenshots into a local review board where the person circles issues and pins numbered comments, then turn their marks into one numbered issue list and ask what to do with it: implement the fixes, make a zip to share, or write a prompt file for another agent. Use when someone wants a "UI tweak round", "UI review", "screenshot every screen", "let me mark up the screens", "find all the small UI issues" or "polish pass" on an app.
---

# UI review board

One round gives one list of every small UI issue the person sees. You capture
the screens. They mark them up in a browser. You read their marks back as a
numbered list. Then you ask what they want done with it: you implement the
fixes, you make a zip they can share, or you write a prompt file for another
agent.

`$SKILL` below is this skill's folder: `~/.claude/skills/ui-review-board` when
it is installed globally, or `skills/ui-review-board` inside a project. Before
the first web capture, run `bun install` in `$SKILL/scripts` (it installs
Playwright), and `bunx playwright install chromium` if no browser is found.

The files in `scripts/` do the mechanical parts. Use them as they are, so every
agent produces the same board and the same report.

| File | What it does |
|---|---|
| `scripts/server.py <dir> [port] [--title NAME]` | Serves the board for one review folder on `127.0.0.1`. Port 8797 by default; when it is taken, the next free one up to 8807, so several reviews can run at once. Prints the URL. Saves to `<dir>/review.json` on every change. Standard library only. |
| `scripts/board.html` | The board: screens on the left, the screenshot fitted to the window at its own aspect ratio (phone, tablet or TV), pen and numbered comment pins, a whole-screen comment, an All issues list. Served by `server.py`. |
| `scripts/report.py <dir>` | Prints the review as one numbered Markdown issue list. |
| `scripts/render_marks.py <dir>` | Draws the circles and numbered pins onto copies of the marked screenshots in `<dir>/marked/`, so an agent can see what was circled. Uses headless Chrome or Chromium. |
| `scripts/web.mjs` | Web capture with Playwright: `login` saves a logged-in session the person creates themselves, `shots` takes full-page captures from a list. |
| `fix-prompt-template.md` | The shape of the final fix prompt. |
| `scripts/android.sh` | adb helpers for the capture pass: `tap_text`, `labels`, `front`, `shot`, `preview`, scrolling and long press. |

## 0. Use the project's review workspace

Every project keeps its review setup in one workspace, so the next round
starts from it instead of rebuilding everything. Which folder depends on what
is being reviewed:

- **A local project** (the skill is called inside a repo):
  `<repo>/.ui-review/`. Its own `.gitignore` contains `*`, so
  nothing in it is ever committed. Don't edit the project's `.gitignore`.
- **A site reviewed by its URL only** (no repo, such as
  https://app.example.com): `~/Documents/ui-reviews/<host>/`.

`node web.mjs workspace <repo dir or url>` prints the right folder and
creates it. `node web.mjs round <repo dir or url>` does the same and starts a
round in it. Both layouts are the same:

```
project.md        the scope answers from step 1, and how to reach the app
captures.json     the web inventory from step 2
rounds/<date>/    one folder per round: shots/, review.json, marked/,
                  issues.md, and the chosen output: attach/ with
                  fix-prompt.md and its zip, or agent-prompt.md
```

`project.md` holds what would otherwise be asked or worked out again:

- what the app is, and whether we have its code;
- **local projects:** the command that starts the app, its local URL and
  port, how to load test data, a test account if one is used, and which
  branch or PRs a round usually includes;
- **URL-only sites:** the live URL and the login URL. Each round reviews
  what is live, and fixes go out as a zip or a prompt file;
- the screen sizes;
- what must never be triggered, with the exact controls ("the payout
  dropdown saves on change");
- states that can't be captured, and why;
- one line per finished round.

How to use it:

- **If the workspace exists**, read `project.md` and `captures.json` first.
  Don't ask the scope questions again. Show the saved answers in one short
  message and ask only what changed, such as new pages. For a local project,
  start the app with the saved command. Then run `node web.mjs round <repo or
  url>`, in the background. Add new pages to `captures.json` first.
- **If it doesn't exist**, create it with `node web.mjs workspace`, then
  write `project.md` after step 1 and `captures.json` after step 2.
- Keep `project.md` current. When the person corrects something during a
  round, such as a control that shouldn't be clicked, write it there.

## 1. Agree on the scope first

Settle these before touching a device, one question at a time:

- **Which build.** Review what will ship next: usually main plus any open PRs
  the person wants included. Build it and say which commits it contains.
- **Which device.** A connected Android phone, an emulator, a browser, or the
  app's own headless renderer.
- **What not to trigger.** List the side effects to avoid. Examples: starting
  playback, playing on another device, sending messages, payments, creating
  shared records, deleting anything. Taps on list rows often start an action,
  so prefer the row's own menu button or a long press to open sheets.
- **Which screen sizes.** For web, usually desktop 1440 by 900 and phone 390
  by 844.

The review lives in the workspace's `rounds/<yyyy-mm-dd>/`, see step 0. Set
`REVIEW_DIR` to that folder.

## 2. Make the inventory

Write the list of captures before you start. Cover, for every main area:

- Each tab or top-level page, in full. Web captures are full page, so one
  capture covers the whole scroll height. On Android, capture the top and
  each scrolled position.
- Every filter, chip or segment value.
- Detail pages of each kind (item, group, person, and so on).
- Every sheet, menu and dialog, opened from each place it can be opened.
- States: empty, loading, in progress, done, error, offline, a long title,
  a missing image. Create a state only when it is safe and reversible, and say
  which ones you could not reach.
- Dark mode for the key screens. Restore the person's theme afterwards.
- For apps driven by a remote or keyboard (TV, set-top, kiosk): the focus on
  each kind of element, the first and last item of a row, a row scrolled
  sideways, and every dialog with each of its buttons focused. Focus is the
  thing reviewers most often find wrong.

Name files `NN-area-state.png` and number them in one unbroken run (`01-home`,
`02-library-songs`, `03-sort-sheet`, and so on). Gaps in the numbers look like
missing screens to the reviewer. Renumber at the end if you removed captures,
but only before the board is opened: renaming after the person has started
marking would detach their marks.

## 3. Capture

### Android

```sh
export REVIEW_DIR=<workspace>/rounds/<date>   # see step 0
source "$SKILL"/scripts/android.sh
adb shell svc power stayon usb      # restore with: adb shell svc power stayon false
```

- Find labels with `labels`, then use `tap_text "<label>"`. Avoid raw
  coordinates except for swipes.
- Run `front` before each batch and after anything that could leave the app.
  If another app is in front, stop: either Back left the app, or the person
  picked up the phone. Never touch a phone the person is using. Tell them and
  wait.
- Back on a root screen leaves the app. Use the app's own close or collapse
  buttons where you can.
- Use `shot_new <name>` instead of `shot`. It refuses a capture that is
  identical to the previous one. A "scrolled" capture that matches the first
  one means the page was too short to scroll, or the swipe started on
  something that took the gesture. Find out which before moving on.
- Check captures as you go with `preview <name>` and look at the small copy.
  Delete any capture that shows the wrong screen, and redo it.
- Before opening the board, run `dupes` and remove every duplicate it lists.
- Check that each screen's content is realistic. A page that is empty or short
  because the test data is thin (no history, no playlists) hides layout
  issues. Say so, and offer to create safe test data first.
- Note small issues you notice while capturing. They go in your summary.

### Web

Use `scripts/web.mjs`. It runs Playwright (installed in `scripts/` with
`bun install`) and handles pages behind a login.

```sh
cd "$SKILL"/scripts
node web.mjs login https://app.example.com/dashboard   # in the background
node web.mjs check https://app.example.com/dashboard
REVIEW_DIR=... node web.mjs shots "$REVIEW_DIR/captures.json"
```

- **Logging in.** Never ask for a password and never type one. The person
  logs in themselves in a real browser window, including 2FA or SSO. Sessions
  are kept per host in `~/.config/ui-review-board/auth/` with mode 600,
  outside the review folder.
- **Let the capture run handle it.** Start `shots` or `round` in the
  background. When the session is missing or expired, it opens one login
  window, prints `LOGIN NEEDED: ...`, waits up to 10 minutes, closes the
  window by itself once the person is back on the page, and carries on with
  the same capture. Tell the person once, in one line, that a login window is
  waiting for them. Then wait for the run to finish.
- **Leave the login window alone.** Don't start another run, `login` or
  `check` while it is open, and don't take screenshots of it. Every extra
  call opens or reloads a window under their cursor. The login never opens
  extra tabs while it saves, so the window stays still.
- If they close the window without logging in, the run stops with
  `FAIL login was not finished`. Ask before trying again.
- `node web.mjs login <url>` and `check <url>` still exist for a first
  login before any captures, and for a quick check. `NO_LOGIN=1` makes a run
  fail instead of opening a window, for unattended runs.
- Write the inventory as `$REVIEW_DIR/captures.json`. Each entry has a `name`
  and `url`, plus optional `width`, `height`, `scale`, `colorScheme`,
  `fullPage` and `steps` (`click`, `hover`, `press`, `scroll`, `wait`,
  `waitFor`). The comment at the top of `web.mjs` shows the format. Use an
  object with `defaults` to capture the same list at a phone size.
- **Long pages.** Captures are full page by default: the whole scroll height
  in one PNG, after a scroll to the bottom and back so lazy content loads. Do
  not add separate "scrolled" captures for web pages. Use `"fullPage": false`
  only when the viewport itself matters: keyboard focus near the top, an open
  menu, a sticky bar after a `scroll` step. Each capture's viewport goes to
  `$REVIEW_DIR/viewports.json`, so keep that file with the shots, and rename
  its keys too if you renumber.
- A phone page at `scale` 3 can be over 10,000 px tall. `shots` warns above
  16,000 px. Use `scale` 2 then.
- Steps never type or submit. A logged-in session is a real account, so a
  `click` can change real data. Only click things that open menus, tabs,
  sheets and dialogs, and never a confirm button inside them.
- Like `shot_new`, it removes a capture that is identical to the one before.
- Capture hover and focus states where they matter (`hover`, `press: Tab`).

### Apps that draw their own frames (TV, embedded, games)

Prefer the app's own off-screen backend over photographing a screen. If the
app can render into memory or to an image (a test backend, a development
window), capture from there at the real output size, usually 1920 by 1080 for
a TV.

- If no capture command exists yet, add a small one in the project, kept out
  of the shipped build or behind a development flag. It starts the app with
  the image backend and fake services, plays a list of input actions (up,
  down, ok, back) and writes a PNG after each named step. Follow the project's
  rules for this: its own branch and PR, or a script outside the repo if the
  person prefers.
- Use fake or recorded data that looks real: full rows, long titles, missing
  posters, an empty section.
- A capture from a real TV (HDMI grabber, phone photo) is a last resort. Say
  so, because colours and scaling will differ.

## 4. Open the board

```sh
python3 "$SKILL"/scripts/server.py "$REVIEW_DIR" --title "<App name>"   # in the background
```

The server prints its URL. It moves to the next free port when 8797 is taken,
so read the URL from its first line rather than assuming the port. Open it for
the person (`open <url>` on macOS, `xdg-open <url>` on Linux). Stop only a
server you started.

The person ends the review with the **Finish review** button. The server then
saves `review.json` with a `submitted` time, prints
`REVIEW SUBMITTED: <path>` and exits. Because it runs in the background, its
exit is your signal to start step 5. Don't wait for a chat message, and don't
poll. If they say "done" in chat instead, go on as well.

Tell the person, briefly:

- Pick a screen on the left. The arrow keys also move between screens.
- **Pen** (P): drag to circle something. Pick a colour next to it, or press
  1 to 6, for example one colour per kind of issue. The arrow icons undo
  and redo (Z or ⌘Z, Shift+Z or ⇧⌘Z).
- **Eraser** (E): click or drag over a stroke to remove it. Undo brings it
  back.
- **Comment** (N): click where the issue is. A box opens next to the pin.
  Type, then **Save** (or Cmd+Enter). Esc or Cancel throws a new pin away.
  Click a pin later to edit or delete it. Drag a pin to move it, or focus it
  and use the arrow keys.
- **Screen comment** (S): a comment about the whole screen.
- Long pages scroll inside the board, one screen high at a time. **Whole
  page** (W) shows the full page at once.
- **All issues** shows every comment as one list. Click one to jump to it.
- Pen strokes and saved comments are stored right away. Press **Finish
  review** when you're done.

Also list what you captured, what you could not capture and why, and the
issues you noticed yourself.

## 5. Read the review back

```sh
python3 "$SKILL"/scripts/report.py "$REVIEW_DIR"
```

- Run `scripts/render_marks.py "$REVIEW_DIR"` and look at every image in
  `marked/`. The report only has the text. Circles often carry the meaning:
  "too much space here" means the circled area. A pin's position (`x 50%, y 20%`) tells you which
  element is meant. On a full-page capture, `y` is a share of the whole page,
  not of the screen. For tall pages it also writes `<shot>-partN.png` crops
  around the marks at full resolution: read those, not the shrunken page.
  A circle without text still marks something: look at it and ask if it is
  unclear. When the person used several pen colours, ask what each colour
  means unless they said so.
- When the person names another app as the reference ("like YouTube Music"),
  capture that app's matching screens too, into `<dir>/reference/`. Don't
  trigger anything there (no playback, no purchases), and put back any filter
  or setting you change.
- Turn the report into one numbered issue list. Group by screen, and merge
  issues that are the same fix on several screens.
- Save the final list in the review folder as `issues.md`, so the next round
  can check which ones were fixed.

### Ask what to do with the issues

Once `issues.md` is saved, ask the person what to do with it. Do this every
round, even when a past round chose an option. Use the question tool when
there is one, with these three options:

1. **Implement the fixes.** You make the changes in this code. Only offer this
   when you have the code: a local project, not a URL-only site.
2. **Make a zip to share.** A fix prompt and its screenshots in one file, for
   someone who will hand it to Claude or Codex without you. See "The fix
   prompt" below.
3. **Write a prompt file for another agent.** One Markdown file that another
   coding agent runs in this project. See "The agent prompt" below.

Show the numbered issue list with the question, so they can choose with it in
view. When they pick an option for some issues and another for the rest
("implement 1 to 9, the rest to a prompt"), do both. Do nothing with the
issues until they answer. Skip the question only when they already said what
they want in this round, and say which option you are following.

### Implement the fixes

- Work through `issues.md` in order. Follow the project's own rules: its
  branch and commit habits, checks, style guide and writing rules.
- Before you build anything bigger than a style or copy change (new features,
  changes to data or planning rules), share a short plan and wait for an OK.
- When a mark is unclear, ask instead of guessing, as for the fix prompt.
- Check each fix at every screen size from the review. Capture the fixed
  screens again with the same `captures.json` entries and compare them with
  `shots/`.
- Tick the fixed items in `issues.md`, and report per fix number what changed
  and how to see it. List what you skipped and why.

### The fix prompt

Write this when the person chose the zip to share.

The deliverable is `fix-prompt.md` in the review folder, zipped with
`attach/` (see step 6). Write it from
`fix-prompt-template.md` next to this file. Assume two things:

- **You have no access to the code.** Describe every issue by what can be
  seen: the page URL, the screen size, the visible text near it, where it sits
  on the page, what is wrong now and what it should look like after. Never
  guess file names, components or CSS classes.
- **The person running it is not technical.** They paste the whole file into
  Claude (Opus) or Codex, in the project, and attach the images it names.
  Nothing in it may need explaining. No "you know the one".

Rules for the content:

- One numbered section per fix, grouped by page. Merge the same fix across
  pages and screen sizes into one section that lists every place.
- Quote the UI text exactly, in its own language (`"Nouvelle demande"`), so
  the tool can search for it.
- Each fix gets a "Done when" line that someone can check by looking:
  "At 390 px wide the switch fits on one line".
- Name the screenshots to attach for each fix, by file name from `marked/`
  (prefer the `-partN` crops) or `shots/`. Copy them into
  `<review-dir>/attach/` with the fix number in front (`03-....png`), so the
  person attaches one folder.
- Put the reviewer's own words under each fix as a quote, then your reading
  of it. When you are not sure what they meant, say so in the fix and ask the
  tool to check with the person instead of guessing.
- Leave out anything the person marked as fine or "not now". List the
  issues you noticed yourself in a separate section, marked as optional.
- Tell the tool what not to touch: behaviour, data, copy that wasn't marked,
  and any action that saves or sends something. Ask it to check every fix at
  each screen size from the review, and to finish with a plain-language list
  of what it changed per fix number.
- Follow the person's writing rules in the prompt as well.

Show the person the path to the zip, to `fix-prompt.md` and to `attach/`.

### The agent prompt

Write this when the person chose a prompt file for another agent. It is
`agent-prompt.md` in the review folder. It uses the same content rules as the
fix prompt, with these differences:

- The reader is a coding agent working in the project, not a person. You may
  name the files, components and tests you found while reading the code, but
  only ones you checked exist. Keep the visible description too, so the agent
  can confirm it found the right place.
- Point to the screenshots by absolute path in `marked/` (prefer the
  `-partN` crops) or `shots/`. Don't make `attach/` or a zip.
- Include how to start the app, sign in and load test data, taken from
  `project.md`, so the agent can check its own work in the browser.
- Name the project's checks to run, and the ones it must never run.
- Tell it to tick the fixed items in `issues.md` and to report per fix number.

Show the person the path to `agent-prompt.md`.

## 6. Clean up

- The server stops itself on **Finish review**. If the person finished in
  chat instead, stop the server you started.
- Restore what you changed on the device: screen timeout, theme, output
  settings, anything you queued or downloaded for a state. Say what you left in
  place and why.
- Keep the round folder. It is the record of the round, and the next round
  checks `issues.md` against it.
- For the zip option only, make `<round>/<project>-fixes-<date>.zip` with
  `fix-prompt.md` and `attach/`, so the person can hand it over in one file.
  Tell them where it is, and reveal it (`open -R <zip>` on macOS).
