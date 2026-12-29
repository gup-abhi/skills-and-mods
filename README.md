# skills-and-mods

Standalone [Claude Code](https://claude.com/claude-code) skills and mods. Each one works in any repo and depends on nothing outside its own folder.

- **Skills** (`skills/`): instructions Claude loads for a kind of task. All ship in one plugin, `gup-abhi-skills`.
- **Mods** (`mods/`): hooks modules that change Claude Code's behaviour. Each mod is its own plugin, so you install only the ones you want.

## Skills

| Skill | What it does |
|---|---|
| [code-review-everything](skills/code-review-everything/SKILL.md) | Reviews a diff or PR through every lens the change needs (spec, standards, breaker, cross-file, tests, design, simplicity, performance, privacy and security, UI, native), one subagent per lens picked from the diff, then verifies each finding and returns one list. |

## Mods

| Mod | What it does |
|---|---|
| [terse](mods/terse/hooks/register.ts) | Adds a telegraphic-reply rule to every prompt, with a short reminder after each tool call: no full sentences, fragments and symbols, at most ~5 lines. |
| [compact-at-200k](mods/compact-at-200k/hooks/register.ts) | Shows a context meter in the status line and runs `/compact` once the context holds 200k tokens. It acts between turns, so a long turn can pass 200k before it compacts. |
| [subagents](mods/subagents/hooks/register.tsx) | Adds a Show/Hide subagents button above the prompt that toggles a pane listing this session's subagents: status, type, task, tokens and age, refreshed every 2s. Click a row to expand that agent's last 12 messages and tool calls in place, again to collapse; `/subagents` opens the pane too. |
| [worktree-env](mods/worktree-env/hooks/register.ts) | When a session starts in (or reloads inside) a git worktree, copies `.env*` files (not `*.example`) from the main checkout's root and top-level folders into the same places in the worktree, never overwriting one already there. `/copy-env` runs it on demand. |
| [no-yes-sir](mods/no-yes-sir/hooks/register.ts) | Adds a system prompt rule so Claude stops acting like a yes-man: before planning or building, it gives a verdict (good, bad, or good with changes) with the main reason, names flaws and simpler options, and waits for an answer when the idea is bad or unclear. |
| [session-finder](mods/session-finder/hooks/register.tsx) | `/sessions` opens a pane listing every Claude Code session on this machine (title, folder, date, messages). Typing filters the list; Enter (or `/sessions <text>`) searches every transcript and shows matching snippets. Open a session to read its messages, then resume it here (same folder), in a new terminal (Windows), or copy its `claude --resume` command. Needs `node` on PATH. |
| [dev-servers](mods/dev-servers/hooks/register.tsx) | `/servers` opens a pane listing the dev servers and clients running for this repo, grouped by worktree: folder, ports and age, refreshed every 15s while the pane shows. Stop kills that one's whole process tree (npm, nodemon and children) and leaves the rest running. Windows only; a server whose command line has no path into the repo (a bare `node index.js`) is not listed. |

## Install

Inside Claude Code:

```
/plugin install gup-abhi-skills --marketplace gup-abhi/skills-and-mods
/plugin install terse --marketplace gup-abhi/skills-and-mods
/plugin install compact-at-200k --marketplace gup-abhi/skills-and-mods
/plugin install subagents --marketplace gup-abhi/skills-and-mods
/plugin install worktree-env --marketplace gup-abhi/skills-and-mods
/plugin install no-yes-sir --marketplace gup-abhi/skills-and-mods
/plugin install session-finder --marketplace gup-abhi/skills-and-mods
/plugin install dev-servers --marketplace gup-abhi/skills-and-mods
```

Where `/plugin` isn't available (for example the VS Code extension), use the CLI from any terminal:

```bash
claude plugin marketplace add gup-abhi/skills-and-mods
claude plugin install gup-abhi-skills@gup-abhi
claude plugin install terse@gup-abhi
claude plugin install compact-at-200k@gup-abhi
claude plugin install subagents@gup-abhi
claude plugin install worktree-env@gup-abhi
claude plugin install no-yes-sir@gup-abhi
claude plugin install session-finder@gup-abhi
claude plugin install dev-servers@gup-abhi
```

Skills then run as `/gup-abhi-skills:<skill-name>`, for example `/gup-abhi-skills:code-review-everything`.

Or, for skills only, by hand: clone once, then link the skills you want into your personal skills folder:

```bash
git clone https://github.com/gup-abhi/skills-and-mods.git ~/skills-and-mods
ln -s ~/skills-and-mods/skills/code-review-everything ~/.claude/skills/code-review-everything
```

To use a skill in one project only, link it into that project's `.claude/skills/` instead. Run `git pull` in `~/skills-and-mods` to update.

## Adding a skill

1. Create `skills/<skill-name>/SKILL.md` with `name` and `description` frontmatter. Extra files the skill needs go in the same folder.
2. Keep it standalone: no references to other skills, project-specific agents, files or branches.
3. Add a row to the Skills table.
4. Bump `version` in `.claude-plugin/plugin.json` so plugin users get the update.

## Adding a mod

1. Create `mods/<mod-name>/` with `.claude-plugin/plugin.json`, `hooks/hooks.json` (`{ "modules": ["./register.ts"] }`) and `hooks/register.ts`.
2. Add an entry to `.claude-plugin/marketplace.json` with `"source": "./mods/<mod-name>"`.
3. Add a row to the Mods table.
4. Run `claude plugin validate mods/<mod-name>`. Bump the mod's own `version` on each change.

## License

[MIT](LICENSE)