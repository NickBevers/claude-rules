<!--
Template for <review-dir>/fix-prompt.md. Replace everything in <angle brackets>.
Delete these comments. The result must read well to someone who has never seen
the code, and work when pasted whole into Claude or Codex inside the project.
-->

# UI fixes for <App name>: review of <date>

You are working in the code of <App name>, a <one line: what the app is and who uses it>.
A UI review found the issues below. Please fix them in this code.

I am not a developer, so I can't point you to files. Every issue is described by
what you see in the browser. Search the code for the quoted text to find the
right place. The screenshots for each fix are attached, with the fix number at
the start of each file name.

## How to work

- Fix only what is listed here. Don't change behaviour, data, prices, wording
  or layout that isn't mentioned.
- Don't run anything that saves, sends, pays or deletes on the live site.
- Check every fix at each screen size it names. The review used
  <desktop: 1440 by 900> and <phone: 390 by 844>.
- When a fix is unclear, or two fixes conflict, ask me before you guess.
- <The project's own rules, if known: "Work on a new branch and open a pull
  request", "Don't add new libraries".>
- When you are done, give me a short list in plain language: for each fix
  number, what you changed and how I can see it. Then list anything you
  skipped and why.

## Pages in this review

- <Page name>: <full URL>. <What the page is for, one line.>
- <...>

<Note pages that need a login: "You need to be logged in to see these pages.">

## Fixes

### <Page name> (<URL>)

#### 1. <Short title in plain words>

- **Where:** <screen size(s)>. <Position: "the header at the top of the
  page, the switch on the right with the labels "Monthly" and
  "Yearly"".>
- **Now:** <What is wrong, as it looks.>
- **Should be:** <What it should look like or do instead.>
- **Reviewer's words:** "<their comment, verbatim>"
- **Also on:** <other pages or sizes with the same problem, or leave out>
- **Screenshots:** `01-<name>.png`, `01-<name>-2.png`
- **Done when:** <A check anyone can do by looking.>

#### 2. <...>

### <Next page>

#### 3. <...>

## Optional: found during capture

These weren't marked by the reviewer. Fix them only if they are quick and
clearly wrong. Otherwise list them back to me.

#### A. <...>

- **Where / Now / Should be / Done when:** <as above>
