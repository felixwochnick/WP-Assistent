<script setup lang="ts">
// Who talks to whom: two programs on the own computer, SSH to the server.
</script>

<template>
  <figure>
    <div class="grid lg:grid-cols-[minmax(0,2.2fr)_auto_minmax(0,1fr)]">
      <div class="place">
        <p class="font-bold text-highlighted">
          Dein Rechner
        </p>
        <div class="mt-3 grid md:grid-cols-[minmax(0,1fr)_auto_minmax(0,1.3fr)]">
          <div class="program">
            <p class="name">
              Claude
            </p>
            <p>Claude Desktop oder Claude Code</p>
          </div>
          <div class="wire wire-md">
            <span>Werkzeuge (MCP)</span>
          </div>
          <div class="program border-t-6 border-signal-400">
            <p class="name">
              WP-Assistent
            </p>
            <p>prüft jeden Befehl, sichert, führt das Protokoll</p>
          </div>
        </div>
      </div>
      <div class="wire wire-lg">
        <span>SSH</span>
      </div>
      <div class="place">
        <p class="font-bold text-highlighted">
          Dein Server
        </p>
        <div class="program mt-3">
          <p class="name">
            WordPress
          </p>
          <p>mit WP-CLI, direkt oder in einem Docker-Container</p>
        </div>
      </div>
    </div>
    <figcaption class="mt-4 max-w-[68ch] text-muted">
      Der Dienst von WP-Assistent ist nur auf deinem Rechner erreichbar. Zur Seite geht es mit dem SSH-Programm deines
      Systems. Auf der Seite selbst läuft kein zusätzliches Plugin.
    </figcaption>
  </figure>
</template>

<style scoped>
.place {
  display: flex;
  flex-direction: column;
  padding: 1rem;
  border-radius: 0.75rem;
  background: var(--cabinet);
}

.place > :last-child {
  flex: 1;
}

.program {
  padding: 0.875rem 1rem 1rem;
  border-radius: 0.375rem;
  background: var(--paper);
  font-size: 1rem;
  line-height: 1.4;
}

.dark .program {
  background: var(--ui-bg);
}

.name {
  color: var(--ui-text-highlighted);
  font: 800 1.5rem/1.3 var(--font-display);
}

/* A line with its name in the middle: down on small screens, to the right on wide ones */
.wire {
  display: flex;
  flex-direction: column;
  align-items: center;
  color: var(--ui-text-highlighted);
  font-size: 1rem;
  line-height: 1.2;
}

.wire span {
  padding: 0.125rem 0.375rem;
}

.wire::before,
.wire::after {
  content: '';
  flex: 1 0 0.875rem;
  width: 3px;
  background: var(--ui-text-highlighted);
}

@media (min-width: 48rem) {
  .wire-md {
    flex-direction: row;
  }

  .wire-md::before,
  .wire-md::after {
    width: auto;
    height: 3px;
  }
}

@media (min-width: 64rem) {
  .wire-lg {
    flex-direction: row;
    padding-top: 2.5rem; /* at the height of the programs, below the name of the computer */
  }

  .wire-lg::before,
  .wire-lg::after {
    width: auto;
    height: 3px;
  }
}
</style>
