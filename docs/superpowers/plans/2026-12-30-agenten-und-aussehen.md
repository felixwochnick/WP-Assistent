# All agents, new look: Implementation Plan

> **For agentic workers:** REQUIRED SUB-SKILL: Use superpowers:subagent-driven-development or superpowers:executing-plans to implement this plan task-by-task. Steps use checkbox (`- [ ]`) syntax for tracking.

**Goal:** Every common agent can be connected with one click, the log names it, live sites are released by people only, and app and website get the sober look of direction A.

**Architecture:** The MCP service stays as it is. A table of agents (`agents.ts`) describes file, format and entry of each program; `clients.ts` works on that table, `config-file.ts` changes one entry in a JSON or TOML text. mcp-stdio passes the name of the agent on to the service in a header. The window gets one new action, `overview`.

**Tech Stack:** as before, plus `jsonc-parser` and `smol-toml` in the service, Instrument Sans and JetBrains Mono from Fontsource.

**Spec:** `docs/superpowers/specs/2026-12-30-agenten-und-aussehen-design.md`

## Global Constraints

- Texts for people German with "du", "Agent" instead of "Claude", "Live"/"Test"; code, comments and tool descriptions English.
- Colours, fonts and the mark exactly as in the table of the spec; light and dark.
- In files of other programs only our entry changes, the previous version is kept as `.bak`.
- Nothing is loaded from other hosts at runtime. No download button on the website.
- Tests never touch the real home folder.

## Review Focus

1. A settings file with comments, trailing commas, CRLF or an inline table: unchanged except for our entry, or refused (Task 1).
2. An agent calls the command line with `yes |`, `--yes` or without a terminal: refused, nothing changes (Task 3).
3. A strange or very long agent name (line breaks, other scripts): shortened and harmless in log, window and terminal (Task 2).
4. Many sites, long names, no site, unreachable sites: the table stays readable at 760 px (Task 4).
5. A backup of the history was deleted by newer ones: no button that cannot work (Task 5).

## Tasks

### Task 1: Agents and their files

**Files:** create `apps/server/src/agents.ts`, `apps/server/src/config-file.ts`; modify `clients.ts`, `api.ts`, `main.ts` (`mcp-config`); test `clients.test.ts`, `config-file.test.ts`

**Interfaces:**
- `config-file.ts`: `readEntry(text, format, path): unknown`, `writeEntry(text, format, path, entry | undefined): string`; `format: 'json' | 'jsonc' | 'toml'`. Both throw when the text is not understood.
- `agents.ts`: `AGENTS: Agent[]` with `id, name, uses, next, format, path, file(place), found(place), entry(command, env)`; `agentName(raw: string): string`; `agentShell(env): string | null`.
- `ClientStatus` gets `uses` and `next`; ids are the ids of `AGENTS`.

- [ ] Tests for every agent: connect, renew, disconnect leaves the rest of the file as it was; comments and trailing commas survive; TOML with other servers, sub tables, inline tables
- [ ] Implementation, `pnpm test`
- [ ] The free command line programs show the entry in a container (`dev/agents`)

### Task 2: The log names the agent

**Files:** `stdio.ts`, `mcp.ts`, `assistant.ts`, `journal.ts`, `api.ts`, `main.ts` (`log`); test `server.test.ts`, `journal.test.ts`

**Interfaces:** header `x-wp-assistant-agent` (URI encoded); `JournalEntry.agent?: string`; `Assistant.read/write/upload(…, agent?)`; action `overview` → `{ sites: Record<id, { backup?: string; last?: { time; agent? } }>, recent: JournalEntry[] }`; `journal` takes `site?`.

### Task 3: Released by people only

**Files:** `main.ts`, `terminal.ts` (moved out of `main.ts`); test `person.test.ts`, `program.e2e.ts`

**Interfaces:** `Terminal.person(question): Promise<boolean>` throws without a terminal or in the shell of an agent.

### Task 4: Window: frame and list of sites

**Files:** `main.css`, `app.config.ts`, `app.vue`, `AppPage.vue`, `pages/index.vue`, `SiteTable.vue`, `format.ts`, `mock-backend.ts`, icons; delete `SiteCabinet.vue`

### Task 5: Window: site, agents, log and the other pages

**Files:** `pages/seiten/[id].vue`, `AccessSwitch.vue` (replaces `AccessBoard.vue`), `EntryList.vue`, `pages/agenten.vue` (replaces `claude.vue`), `protokoll.vue`, `medien.vue`, `einstellungen.vue`, `verbinden.vue`; test `window.test.mjs`

### Task 6: Website

**Files:** `apps/website/**`, pictures from `apps/desktop/test/shots.mjs`

### Task 7: Documents and release notes

**Files:** `README.md`, `CHANGELOG.md`, project description, version 0.2.0

- [ ] All tests, packaged app in the container, independent review, pull request
