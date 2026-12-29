# Design skills

Give a version at most one general design skill. Their rules contradict each other, and
no test we found scored a combination. Always keep one version with no skill at all.

## What was measured

[Slop Bench](https://daily.dev/slop-bench/) built 1,600 pages and counted signs of
generic AI design. Lower is better. It has no human vote, so a low score means "less
generic", not "beautiful". Differences below about 1 point say little.

| Setup | Opus 5.5 | Opus 5.6 | GPT-6.2 Sol |
|---|---|---|---|
| No skill | 12.5 | 9.3 | 19.0 |
| Google DESIGN.md | 11.6 | 4.8 | 7.3 |
| Unslop UI playbook | 8.4 | 7.0 | 11.8 |
| Hallmark | 10.1 | 8.1 | 11.0 |
| Impeccable | 14.1 | 9.6 | 8.1 |
| Anthropic frontend-design | 10.7 | 9.6 | 14.6 |
| Taste Skill | 19.0 | 11.0 | 14.4 |
| UI UX Pro Max | 17.6 | 11.3 | 21.7 |

GPT-6.3 Astra was only tested without a skill, at 9.3. Sonnet was not tested.

One plain line also helped Claude: "Avoid unnecessary secondary labels and descriptions.
Let the layout do the explaining." It is part of the build prompt.

## Defaults

Every version already follows a DESIGN.md from step 2. On top of that:

| Model | First choice | To compare with |
|---|---|---|
| Claude Opus | None | `Nutlope/hallmark` |
| GPT Sol | `pbakaus/impeccable` | None |
| GPT Astra, Claude Sonnet | None, there is no data | `Nutlope/hallmark` |

The user's own `~/.design-lab/results.md` beats this table.

## Specialists, for the winner only

| Need | Skill |
|---|---|
| Scroll scenes and timelines | `greensock/gsap-skills`, `gsap-scrolltrigger` and `gsap-timeline` |
| Small interactions and easing | `emilkowalski/skills`, `emil-design-eng` |
| Motion that feels off | `emilkowalski/skills`, `improve-animations` |
| Code review of the interface | `vercel-labs/agent-skills`, `web-design-guidelines` |
| One 3D effect, such as water or cloth | The matching skill in `MengTo/Skills` |

`MengTo/Skills` has good notes on materials, light and cameras. Many of them build the
object itself in code. Use them on a model that already passed the asset gate.

## Installing one

Inside the version's worktree, never globally:

```sh
npx -y skills add <owner/repo> --skill <name> --agent claude-code codex --yes
```

Check the flags with `npx -y skills add --help` first, and read the SKILL.md that landed.
