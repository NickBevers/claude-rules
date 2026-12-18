# Web capture

Read this before a web capture: the inventory format, run modes, login and the capture rules.

Use `scripts/web.mjs`. It runs Playwright (installed in `scripts/` with
`bun install`) and handles pages behind a login.

```sh
cd "$SKILL"/scripts
node web.mjs login https://app.example.com/dashboard   # in the background
node web.mjs check https://app.example.com/dashboard
node web.mjs discover https://app.example.com [project-dir]   # draft inventory
./ui-review <project-dir or url>                             # a round, quiet
```

- **Discover and logins.** With a saved session, `discover` opens only the
  start page and writes its links unvisited. `--crawl-logged-in` follows
  links as that account: use it only with a test account. Either way it skips
  path segments such as `approve`, `export`, `send`, `delete` and `logout`.
- **Expired sessions.** `check`, `discover` and every capture run read the
  saved cookies' expiry, so an expired session asks for a login instead of
  capturing whatever page the app shows logged out.
- **Quiet output.** `--quiet` (always on in `ui-review`) prints one summary
  line, the failures and the round folder, so reading the result costs few
  tokens. Leave it off when you need the ten slowest captures.

- **How the app runs.** The inventory's `app` section names one or more
  modes, and `default` picks one. `--mode <name>` overrides it for a run, and
  `--mode none` uses the app as it is running. Without an `app` section the
  app must already be running. A mode can have:
  - `before`: shell commands run in the project folder first, such as a
    build. When it fails, nothing is captured.
  - `start`: a command that serves the app, run in the background for the
    round and stopped afterwards. The run waits until `url` (or the first
    capture's URL) answers, up to `startTimeout` seconds (120 by default).
    Its output goes to `app-<mode>.log` in the workspace.
  - `stop`: for a `start` command that moves the app to the background and
    returns, such as newer `astro preview`. It ends the app after the round.
    Without it, such a start stops the run with an explanation.
  - `after`: shell commands that undo `before`. It always runs, also after a
    failure or when the run is stopped, so make it safe to run twice.
  - `cwd`: where the commands run, relative to the workspace. The project
    folder by default.

  Examples. A Laravel app with Vite whose dev server keeps running: `before`
  builds and sets `public/hot` aside, `after` puts it back. A static site:
  `before` builds, `start` serves the output folder, `url` is its address. A
  dev-only stack: one mode with `start` set to its dev command. Never put a
  command in a mode that drops or reseeds a database, deploys, or pushes.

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
- Write the inventory as `captures.json` in the workspace (see step 0). Each
  entry has a `name` and `url`, plus optional `width`, `height`, `scale`,
  `colorScheme`, `fullPage`, `ready`, `status` (an expected error status, such
  as 404 for a not-found page) and `steps` (`click`, `hover`, `press`,
  `scroll`, `scrollIn`, `wait`, `waitFor`). The comment at the top of
  `web.mjs` shows the format. Use an object with `defaults` to capture the
  same list at a phone size.
- **Several screen sizes.** Define the sizes once in a top-level `sizes` map
  and give each entry a `widths` list. Each width becomes its own capture,
  named `NNN-<name>-<width>` and numbered in one run. A page without steps
  loads once per browser context and is resized through its widths. A state
  reached by steps (an open drawer, a hover) loads fresh at every width,
  unless the entry sets `"reloadPerWidth": false`. Use `stepsFrom` when the
  steps change at a breakpoint, for example a click below 1024 and a hover
  above it: `"stepsFrom": { "1024": [ { "hover": "..." } ] }`.
- **Speed.** Set `"concurrency"` in the inventory, or pass `--concurrency N`.
  Match it to what the server can take, such as its worker count. Four is a
  good start for a local app. Use `waitFor` on the element a step opens
  rather than a fixed `wait`. Leave out `settle` unless a capture needs it.
- **Hidden controls.** A control in an overflow menu takes two clicks: the
  menu, then the item. A control in a column scrolled out of view needs a
  `scrollIn` step first: `{ "scrollIn": "<scroll container>", "x": "end" }`.
  Grids often render only the columns in view, so the control does not exist
  until the column is scrolled in. When a real user would also have to
  scroll to reach it, note that as an issue.
- **After a run.** It prints the run time and the ten slowest captures, with
  load, steps, scroll and screenshot time for each. `capture-log.json` in the
  round folder records every capture's status and error. A failed capture is
  retried once on a fresh page. Run
  `REVIEW_DIR=<round> node web.mjs shots <captures.json> --failed-only` to
  retake only what failed or is missing, without starting a new round.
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
- Like `shot_new`, it removes a capture reached by steps that is identical to
  the state before it at the same width, because the steps changed nothing.
- Capture hover and focus states where they matter (`hover`, `press: Tab`).
