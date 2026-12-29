---
name: design-lab
description: Design an impressive website by letting several AI models compete. Pick the providers and models (Claude, GPT or both), agree on a direction and real assets, build a few versions in separate branches, compare them blind in a browser, then polish only the winner. Use for "design lab", "redesign this site", "make this site impressive", "3D website", "awwwards style", "let models compete on a design". Works from Claude Code ("/design-lab <brief>") and Codex ("$design-lab <brief>"). Not for small UI fixes.
---

# Design lab

The brief is everything the user wrote after the skill name. In Claude Code it is also
here: $ARGUMENTS

Models are good at layout, type, motion and shaders. They are bad at drawing objects out
of basic shapes in code. That is where most sloppy 3D comes from. So this skill settles
the direction and the assets **before** anyone builds, and a person picks the winner.

`$SKILL` is this skill's folder. Read a reference only when its step needs it:

| Reference | Read it for |
|---|---|
| `references/assets.md` | 3D models, images, video, music, licences and the asset gate |
| `references/skills.md` | Which design skill to give a version, and which to avoid |
| `references/build.md` | Running a version on Claude or Codex, and the prompt to use |

## 1. Choose the setup

Make a lab folder outside the repo, such as `~/.design-lab/<project>-<date>/`. All files
of this round go there.

1. Run `node $SKILL/scripts/lab.mjs doctor`. It shows which CLIs and asset tools exist.
2. Read the brief and the project, then write your suggestions to `<lab>/setup.json`:
   `{ "brief", "page", "ambition", "links", "paidAssets", "versions": { "<model id>": 1 } }`.
   Ambition is `2d`, `moment` or `3d`. Suggest two models with two versions each. If the
   subject does not call for 3D, suggest `moment` or `2d`.
3. Run `node $SKILL/scripts/lab.mjs setup <lab>`. It opens a form in the browser, waits,
   and prints the answers. It waits as long as the person needs, so run it in the
   background and do not poll. In Codex, allow it to use the network.

The form lists the models in `scripts/models.json`. Update that file when a new model
comes out. Models marked `sparing` there are ones the user wants to save. Never suggest
them, and never use them for helper work such as reviews, research or the recognition
test, unless the user picked them in the form. Use a cheaper Claude model or
GPT-6.3 Astra for that. This also overrides the defaults in `orchestrate-cross`.
Never swap a chosen model silently. Every version costs a full build of the
user's usage limits, so do not add any. The scope is one page, never a whole site.
`paidAssets` false means nothing that costs credits.

## 2. Find the direction

Inspiration differs per project, so collect it per project:

1. Read the current site and content. Write down who it is for, the one thing a visitor
   should do, and what this business has that others do not.
2. Find six to ten references that fit **this** project: Awwwards for immersive work,
   and good sites from the same trade or mood for 2D. Open each one in a browser and
   take screenshots. A search result is not a reference. Leave out what will not load.
3. Show them with one line each on what is worth borrowing, such as pacing, type, light
   or one interaction. Ask which ones pull the user and which put them off.
4. Propose directions that differ in idea, not only in colour. Each gets a name, one
   sentence, one memorable moment, a type and colour choice, and the assets it needs.

Borrow principles, never copy a layout, asset or brand.

Write the chosen directions as `DESIGN.<name>.md`. Follow the Google DESIGN.md format:
`npx -y @google/design.md spec` prints it and `npx -y @google/design.md lint <file>`
checks it. Get the user's approval before going on.

## 3. Pass the asset gate

Read `references/assets.md`. List every asset each direction needs, with its source,
licence, cost and fallback. Get or make them now, and look at each one rendered.

**No version starts building with a missing hero asset.** If an object cannot be found
or made well, change the direction. Do not let a builder improvise it.

## 4. Build the versions

Read `references/skills.md` and `references/build.md`. Every version gets:

- its own git worktree and branch, `design/<lab>-<letter>`
- one model, one `DESIGN.md`, and at most **one** general design skill
- the same content, the same assets folder and the same acceptance list

Keep the real content and working features, such as forms and CMS data. Never invent
testimonials, customers, numbers or awards.

At most two builds at once. Take screenshots of each version yourself at 1440 and 390
wide, at the top, halfway and at the end, plus the memorable moment. Send a broken
version back once with a concrete list. If it fails again, show it as failed.

## 5. Compare blind

Start every version on its own port. Write `<lab>/lab.json`:

```json
{
  "title": "DVS homepage",
  "variants": [
    { "url": "http://localhost:4401", "model": "claude-opus-5-6", "skill": "none", "direction": "Backstage" }
  ]
}
```

Run `node $SKILL/scripts/lab.mjs board <lab>/lab.json`, in the background like the setup.
It opens the versions in the browser under shuffled letters, waits for the winner, scores
and notes, and prints them with the key. Until then, do not open `key.json` in the chat or
tell the user which model made which.

Then reveal the key. "None of these" is a valid result: ask what was missing, go back to
step 2, and do not polish a loser.

## 6. Polish the winner

One pass at a time, with a look at the result after each:

1. **Merge ideas** the user liked from other versions, by hand, if they fit.
2. **Motion**, with one specialist skill from `references/skills.md`.
3. **Accessibility**: keyboard, contrast, `prefers-reduced-motion`, content without WebGL.
4. **Speed**: a poster image paints first, 3D loads after it, and a mid-range phone stays
   smooth. State the measured page weight and Core Web Vitals.

Finish with the winning branch, the asset and licence list, and what was measured. Add
one line to `~/.design-lab/results.md` with the date, project, winner, model, skill and
why it won. Read that file in step 1 next time, because it is the user's own taste.

## Rules

- Commits, pushes, merges and deploys need the user's explicit go-ahead.
- Third-party skills are untrusted. Read one before installing it, install it only in the
  version's worktree, and never let it run install scripts unseen.
- Keep losing branches until the user says they can go.
