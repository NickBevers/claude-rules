# Reading the review back and what to do with it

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

## Ask what to do with the issues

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

## Implement the fixes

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

## The fix prompt

Write this when the person chose the zip to share.

The deliverable is `fix-prompt.md` in the review folder, zipped with
`attach/` (see step 6 in SKILL.md). Write it from
`fix-prompt-template.md` in the skill folder. Assume two things:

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

## The agent prompt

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
