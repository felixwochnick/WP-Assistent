<script setup lang="ts">
// The agents that the app connects itself, and where the entry goes on Linux. Taken from apps/server/src/agents.ts.
const AGENTS = [
  { name: 'Claude Desktop', uses: 'Desktop-App', entry: '~/.config/Claude/claude_desktop_config.json' },
  { name: 'Claude Code', uses: 'Befehlszeile und Editor', entry: 'claude mcp add' },
  { name: 'ChatGPT und Codex', uses: 'Desktop-App, Befehlszeile und Editor, ein gemeinsamer Eintrag', entry: '~/.codex/config.toml' },
  { name: 'Cursor', uses: 'Editor und Befehlszeile', entry: '~/.cursor/mcp.json' },
  { name: 'GitHub Copilot', uses: 'VS Code und Befehlszeile', entry: '~/.copilot/mcp-config.json' },
  { name: 'Google Antigravity', uses: 'Desktop-App, Editor und Befehlszeile', entry: '~/.gemini/config/mcp_config.json' },
  { name: 'Gemini CLI', uses: 'Befehlszeile', entry: '~/.gemini/settings.json' },
  { name: 'Zed', uses: 'Editor', entry: '~/.config/zed/settings.json' },
  { name: 'opencode', uses: 'Befehlszeile und Desktop-App', entry: '~/.config/opencode/opencode.jsonc' },
  { name: 'Cline', uses: 'Befehlszeile', entry: '~/.cline/data/settings/cline_mcp_settings.json' },
  { name: 'Devin', uses: 'Desktop-App (früher Windsurf) und Befehlszeile', entry: '~/.config/devin/mcp_config.json' }
]
</script>

<template>
  <table class="facts facts-stacked" role="table">
    <caption class="sr-only">
      Unterstützte Agenten
    </caption>
    <thead role="rowgroup">
      <tr role="row">
        <th scope="col" role="columnheader" class="w-[28%] lg:w-[35%]">
          Agent
        </th>
        <th scope="col" role="columnheader" class="w-[32%] lg:w-[30%]">
          Gilt für
        </th>
        <th scope="col" role="columnheader">
          Eintrag in
        </th>
      </tr>
    </thead>
    <tbody role="rowgroup">
      <tr v-for="agent in AGENTS" :key="agent.name" role="row">
        <th scope="row" role="rowheader">
          {{ agent.name }}
        </th>
        <td role="cell" class="lg:pr-10!">
          {{ agent.uses }}
        </td>
        <td role="cell">
          <code><CommandText :text="agent.entry" /></code>
        </td>
      </tr>
      <tr role="row">
        <th scope="row" role="rowheader">
          Jeder andere Agent mit MCP über stdio
        </th>
        <td role="cell" class="lg:pr-10!">
          Eintrag aus der App kopieren und selbst einfügen
        </td>
        <td role="cell">
          <code><CommandText text="wp-assistant mcp-stdio" /></code>
        </td>
      </tr>
    </tbody>
  </table>
</template>
