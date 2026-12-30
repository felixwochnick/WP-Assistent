<script setup lang="ts">
// What agents work on: the request of the person and the WP-CLI command it leads to.
const WORK = [
  { area: 'Plugins und Themes', request: 'Aktualisiere Contact Form 7.', command: 'wp plugin update contact-form-7' },
  { area: 'Einstellungen', request: 'Stell die Zeitzone auf Berlin.', command: 'wp option update timezone_string Europe/Berlin' },
  { area: 'Benutzer', request: 'Leg für Jana Lehmann ein Konto als Redakteurin an.', command: 'wp user create jana jana@example.org --role=editor' },
  { area: 'Inhalte', request: 'Ändere die Öffnungszeiten auf der Kontaktseite.', command: 'wp post update 214 -' },
  { area: 'Medien', request: 'Lade das Teamfoto hoch und schreib einen Alt-Text dazu.', command: 'wp media import teamfoto.jpg --alt="Unser Team"' }
]
</script>

<template>
  <table class="facts facts-stacked" role="table">
    <caption class="sr-only">
      Beispiele für Aufträge und die Befehle dazu
    </caption>
    <thead role="rowgroup">
      <tr role="row">
        <th scope="col" role="columnheader" class="w-[20%]">
          Bereich
        </th>
        <th scope="col" role="columnheader" class="w-[45%]">
          Du schreibst zum Beispiel
        </th>
        <th scope="col" role="columnheader">
          Auf der Seite läuft dann
        </th>
      </tr>
    </thead>
    <tbody role="rowgroup">
      <tr v-for="work in WORK" :key="work.area" role="row">
        <th scope="row" role="rowheader">
          {{ work.area }}
        </th>
        <td role="cell">
          „{{ work.request }}“
        </td>
        <td role="cell">
          <code><CommandText :text="work.command" /></code>
        </td>
      </tr>
    </tbody>
  </table>
</template>
