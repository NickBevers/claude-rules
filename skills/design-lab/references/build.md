# Building a version

## Worktree

```sh
git worktree add -b design/<lab>-<letter> ../<repo>-<letter> <base>
```

Copy in the approved `DESIGN.<name>.md` as `DESIGN.md`, plus `ASSETS.md` and the assets.
Install dependencies there. `.env` files are not copied by git. Ask the user to supply
one if the build needs it, and never print its contents.

## Prompt

Write it to a file outside the repo. Use the same text for every version, and only change
the direction and the skill line.

```
Build the <page> of <project> in this worktree. Follow DESIGN.md for the visual design.
Goal: <what a visitor should do>. Audience: <who>.
Memorable moment: <the one from the direction>.
Design skill: <name, or "none">. Do not use any other design skill, also not global ones.

Assets: use only the files listed in ASSETS.md. If something is missing, stop and report
it. Never model a real object out of basic shapes in code.
Content: keep all real text, data loading, forms and links working. Never invent
testimonials, logos, customers, numbers or awards.
Avoid unnecessary secondary labels and descriptions. Let the layout do the explaining.

Avoid these known signs of generic AI design unless DESIGN.md asks for one: small
all-caps labels above headings, a pill above the main heading, coloured glows, one serif
italic word in a sans heading, grids of icon cards, gradients everywhere, a coloured
stripe on cards.

Acceptance:
- Works at 390 and 1440 wide without sideways scrolling or console errors.
- Usable by keyboard, readable contrast, calm with prefers-reduced-motion.
- Page content and main action are there without WebGL and before it loads.
- <build command> passes.

Look at your own page in a browser at both widths before you finish, and fix what looks
off. Do not spawn subagents. Do not commit, push or deploy.
Return: files changed, checks run with results, what you are least happy with.
```

## Running it

Use the native lane for your own provider and the CLI for the other one. If the
`orchestrate-cross` skill is installed, follow its dispatch section, because it has the
tested flags. In short:

```sh
# Codex, from Claude Code
env -u ANTHROPIC_API_KEY -u OPENAI_API_KEY codex exec -m <model> \
  -c model_reasoning_effort=medium --disable multi_agent -s workspace-write \
  -C <worktree> -o <out.md> - < <prompt.md>

# Claude, from Codex. Run it inside the worktree
env -u ANTHROPIC_API_KEY -u OPENAI_API_KEY claude -p --model <model> \
  --permission-mode acceptEdits --allowedTools "Read" "Glob" "Grep" "Bash(<build command>)" \
  --disallowedTools "Agent" --output-format json < <prompt.md> > <out.json>
```

Never bypass permissions or sandboxes. A foreign worker often has no browser, so check
its page yourself and send back what you see.
