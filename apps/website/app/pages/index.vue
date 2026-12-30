<script setup lang="ts">
const REQUESTS = [
  { area: 'Plugins und Themes', text: 'Welche Plugins haben Updates? Aktualisiere sie auf der Testseite.' },
  { area: 'Einstellungen', text: 'Stell die Zeitzone auf Berlin.' },
  { area: 'Benutzer', text: 'Leg ein Konto mit der Rolle Redakteur an.' },
  { area: 'Inhalte', text: 'Ändere die Öffnungszeiten auf der Kontaktseite.' },
  { area: 'Medien', text: 'Lade das Teamfoto hoch und schreib einen Alt-Text dazu.' }
]

const STATUS = [
  { part: 'Dienst und Befehlszeile für Linux', state: 'Vorhanden', icon: 'i-lucide-check', text: 'Getestet mit WordPress in Docker, Anmeldung mit Schlüssel und mit Passwort.' },
  { part: 'App mit Fenster', state: 'In Arbeit', icon: 'i-lucide-hammer', text: 'Seiten verbinden, Ordner freigeben, Claude anschließen und das Protokoll ansehen, ohne Befehle zu tippen.' },
  { part: 'Seiten bei einem Hoster', state: 'Nicht getestet', icon: 'i-lucide-circle-help', text: 'Eine Prüfung mit einer Seite bei IONOS ist geplant.' },
  { part: 'macOS auf Apple Silicon', state: 'Geplant', icon: 'i-lucide-calendar', text: 'Kommt nach Linux.' }
]

const FLOW = [
  { title: 'Seite verbinden', text: 'Du gibst den SSH-Zugang an, mit Schlüssel oder Passwort, und bestätigst den Fingerabdruck des Servers. WordPress und WP-CLI sucht das Programm selbst.' },
  { title: 'Claude verbinden', text: 'Claude Desktop oder Claude Code bekommt einen Eintrag für WP-Assistent und startet ihn danach von selbst.' },
  { title: 'Auf Zuruf arbeiten', text: 'Du schreibst, was du brauchst. Claude sieht sich die Seite an und ändert sie, wenn du Änderungen erlaubt hast.' }
]

const NEEDS = [
  'Linux mit `ssh`. Für Passwörter außerdem einen Schlüsselbund (GNOME, KDE) mit `secret-tool`; das Paket heißt `libsecret-tools` (Debian, Ubuntu) oder `libsecret` (Arch, Fedora).',
  'Eine WordPress-Seite mit SSH-Zugang und WP-CLI, direkt auf dem Server oder in einem Docker-Container.',
  'Claude Desktop oder Claude Code.'
]

const FORMATS = [
  { kind: 'Bilder', types: 'JPEG, PNG, GIF, WebP, AVIF' },
  { kind: 'Videos', types: 'MP4, MOV, WebM' },
  { kind: 'Ton', types: 'MP3, M4A, WAV, OGG' },
  { kind: 'Dokumente', types: 'PDF' }
]

const SAFETY = [
  { title: 'Echte Seiten sind zuerst nur lesbar', text: 'Claude kann sie ansehen, aber nicht ändern, bis du es erlaubst. WP-Assistent gibt Claude kein Werkzeug, um das selbst umzustellen. Änderungen erlaubst du mit:', command: 'wp-assistant site access meine-seite write' },
  { title: 'Vor jeder Änderung eine Sicherung', text: 'Auf echten Seiten wird vorher die Datenbank gesichert, auf deinem Rechner. Klappt das nicht, passiert nichts. Die letzten zehn Sicherungen bleiben, und du kannst sie zurückspielen. Du siehst sie mit:', command: 'wp-assistant backup list meine-seite' },
  { title: 'Alles steht im Protokoll', text: 'Jeder Befehl mit Zeit, Seite, Ergebnis und zugehöriger Sicherung. Du liest es mit:', command: 'wp-assistant log' },
  { title: 'Das Passwort bleibt im Schlüsselbund', text: 'Du gibst es einmal ein. Es liegt nur im Schlüsselbund deines Systems. Claude, das Protokoll und die Konfiguration sehen es nie.' },
  { title: 'Kein unbekannter Server', text: 'Das Programm zeigt den Fingerabdruck des Servers, und du bestätigst ihn. Ändert er sich später, bricht die Verbindung ab.' }
]

const LIMITS = [
  { title: 'Erlaubte Änderungen reichen weit', text: 'Claude kann dann alles, was dein SSH-Benutzer kann, auch PHP-Code ausführen. Bei einem Hosting-Paket betrifft das womöglich weitere Seiten im selben Paket.' },
  { title: 'Claude Code hat eine eigene Befehlszeile', text: 'Je nach deinen Einstellungen führt es dort selbst Befehle aus, also auch die von WP-Assistent. Erlaube ihm Befehle mit `wp-assistant` nicht dauerhaft, sonst kann es eine echte Seite selbst freigeben. Claude Desktop hat keine solche Befehlszeile.' },
  { title: 'Was Claude liest, geht an Anthropic', text: 'Das können personenbezogene Daten sein, zum Beispiel Benutzer oder Bestellungen, und Zugangsdaten, die ein Plugin in seinen Einstellungen ablegt. Kläre das, bevor du solche Seiten verbindest.' },
  { title: 'Gesichert wird nur die Datenbank', text: 'Gelöschte Dateien kommen damit nicht zurück, und hochgeladene verschwinden nicht. Tabellen, die erst nach der Sicherung entstanden sind, bleiben stehen.' },
  { title: 'Testseiten werden nicht gesichert', text: 'Claude darf sie sofort ändern. Ordne eine Seite, auf die es ankommt, deshalb immer als echte Seite ein.' },
  { title: 'Nicht in der ersten Version', text: 'Claude im Browser oder auf dem Handy, Hoster ohne SSH, Umzug zu einem anderen Hoster, gekaufte Plugins als ZIP-Datei und Windows.' }
]
</script>

<template>
  <div>
    <section aria-labelledby="top-title" class="pb-14 pt-10 lg:pb-20 lg:pt-16">
      <UContainer>
        <div class="grid items-end gap-x-14 gap-y-6 lg:grid-cols-[minmax(0,7fr)_minmax(0,5fr)]">
          <h1 id="top-title" class="text-[2.75rem] leading-[0.98] sm:text-6xl lg:text-7xl">
            Pflege deine <span class="whitespace-nowrap">WordPress-Seiten</span> im Gespräch mit Claude
          </h1>
          <div class="max-w-[60ch] space-y-4">
            <p class="text-xl leading-normal">
              WP-Assistent läuft auf deinem Rechner und verbindet Claude per SSH mit deinen Seiten: für Plugins, Themes,
              Einstellungen, Benutzer, Inhalte und Medien.
            </p>
            <p class="text-muted">
              Das Projekt steht am Anfang. Es gibt eine Befehlszeile für Linux, das Fenster dazu ist in Arbeit.
              <a href="#stand" class="link">Was schon geht, was noch fehlt</a>
            </p>
          </div>
        </div>
        <KeyBoard class="mt-10 lg:mt-12" />
      </UContainer>
    </section>

    <PageSection id="zweck" title="Was das Programm macht" paper>
      <p class="max-w-[62ch] text-xl leading-normal">
        Claude bekommt Werkzeuge für deine Seiten. Damit führt es dort Befehle mit
        <a href="https://wp-cli.org" class="link whitespace-nowrap">WP-CLI</a> aus, dem Kommandozeilenprogramm für WordPress. Du tippst
        keine Befehle, sondern sagst, was du brauchst:
      </p>
      <dl class="mt-8 space-y-4">
        <div v-for="request in REQUESTS" :key="request.area" class="sm:grid sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-6">
          <dt class="text-muted">
            {{ request.area }}
          </dt>
          <dd class="font-semibold text-highlighted">
            „{{ request.text }}“
          </dd>
        </div>
      </dl>
      <h3 class="mt-12 text-2xl font-bold leading-tight">
        Für wen es gedacht ist
      </h3>
      <p class="mt-3 max-w-[62ch]">
        Für dich, wenn du WordPress-Seiten selbst betreust, per SSH auf sie zugreifen kannst und Claude Desktop oder Claude
        Code benutzt. Eigene Testseiten in Docker und fertig gehostete Seiten behandelt WP-Assistent mit denselben
        Werkzeugen.
      </p>
    </PageSection>

    <PageSection id="stand" title="Was schon geht, was noch fehlt" text="Versionen mit der Nummer 0.x.y sind Vorabversionen. Nimm sie zuerst für eine Testseite.">
      <dl class="space-y-7">
        <div v-for="item in STATUS" :key="item.part" class="gap-6 sm:grid sm:grid-cols-[11rem_minmax(0,1fr)]">
          <dt class="contents">
            <span class="flex items-center gap-2.5 text-highlighted sm:col-start-1 sm:h-7">
              <UIcon :name="item.icon" class="size-5 shrink-0" />{{ item.state }}
            </span>
            <span class="text-xl font-bold leading-7 text-highlighted sm:col-start-2">{{ item.part }}</span>
          </dt>
          <dd class="max-w-[60ch] sm:col-start-2 sm:-mt-5">
            {{ item.text }}
          </dd>
        </div>
      </dl>
    </PageSection>

    <PageSection id="ablauf" title="So läuft es ab" paper>
      <ol class="grid gap-8 md:grid-cols-3">
        <li v-for="(step, i) in FLOW" :key="step.title">
          <span class="number-tag" aria-hidden="true">{{ i + 1 }}</span>
          <h3 class="mt-4 text-2xl font-bold leading-tight">
            {{ step.title }}
          </h3>
          <p class="mt-2">
            {{ step.text }}
          </p>
        </li>
      </ol>
      <template #wide>
        <ConnectionFigure class="mt-4" />
      </template>
    </PageSection>

    <PageSection id="anleitung" title="Heute einrichten" text="Im Moment geht das über die Befehlszeile unter Linux. Fang mit einer Testseite an.">
      <h3 class="text-2xl font-bold leading-tight">
        Was du brauchst
      </h3>
      <ul class="mt-3 max-w-[66ch] list-disc space-y-2 pl-5">
        <li v-for="need in NEEDS" :key="need">
          <RichText :text="need" />
        </li>
      </ul>

      <ol class="mt-14 space-y-14">
        <InstallStep :number="1" title="Programm bauen">
          <p>
            Vorabversionen erscheinen im <a :href="REPO" class="link">Repository</a>. Aus dem Quelltext baust du das
            Programm mit Git, pnpm und einem offiziellen Node 24 von nodejs.org. Das Node aus Arch oder Homebrew lehnt das
            Build-Skript ab.
          </p>
          <CodeBlock :code="`git clone ${REPO}.git\ncd WP-Assistent\npnpm install\npnpm build:companion`" />
          <p>
            Leg das Ergebnis an einen festen Ort, zum Beispiel nach <code class="text-[0.88em]">~/.local/bin</code>:
          </p>
          <CodeBlock code="install -D dist/companion/wp-assistant ~/.local/bin/wp-assistant" />
        </InstallStep>

        <InstallStep :number="2" title="Seite verbinden">
          <p>Eine Testseite in einem Container, Anmeldung mit SSH-Schlüssel:</p>
          <CodeBlock code="wp-assistant site add &quot;Testseite&quot; --host mein-server --user admin --container wordpress --test" />
          <p>
            Eine echte Seite, Anmeldung mit Passwort. Durch <code class="text-[0.88em]">--live</code> steht sie zuerst auf
            „Nur lesen“. Gibst du weder <code class="text-[0.88em]">--live</code> noch <code class="text-[0.88em]">--test</code>
            an, fragt das Programm nach.
          </p>
          <CodeBlock code="wp-assistant site add &quot;Meine Seite&quot; --host ssh.example.org --user web123 --password --live" />
          <p>Das Programm zeigt den Fingerabdruck des Servers. Vergleiche ihn mit der Angabe deines Hosters, bevor du ihn bestätigst.</p>
        </InstallStep>

        <InstallStep :number="3" title="Ordner für Bilder freigeben">
          <CodeBlock code="wp-assistant folder add ~/Bilder/Webseite" />
        </InstallStep>

        <InstallStep :number="4" title="Claude verbinden">
          <p>Claude Code:</p>
          <CodeBlock code="claude mcp add --scope user wp-assistant -- &quot;$(command -v wp-assistant)&quot; mcp-stdio" />
          <p>
            Claude Desktop: Übernimm die Ausgabe dieses Befehls in <code class="text-[0.88em] [overflow-wrap:anywhere]">claude_desktop_config.json</code>
            und starte Claude neu.
          </p>
          <CodeBlock code="wp-assistant mcp-config" />
        </InstallStep>

        <InstallStep :number="5" title="Den ersten Auftrag geben">
          <p>Zum Beispiel:</p>
          <p class="text-xl font-semibold leading-snug text-highlighted">
            „Leg auf der Testseite eine Seite ‚Über uns‘ an und nimm das Teamfoto als Beitragsbild.“
          </p>
        </InstallStep>
      </ol>
    </PageSection>

    <PageSection id="medien" title="Bilder, Videos und andere Dateien" paper>
      <div class="grid gap-10 md:grid-cols-2">
        <div>
          <h3 class="flex items-center gap-3 text-2xl font-bold leading-tight">
            <UIcon name="i-lucide-folder-check" class="size-6 shrink-0" />Von deinem Rechner
          </h3>
          <p class="mt-3">
            Claude kann nur Dateien aus Ordnern hochladen, die du freigibst. Versteckte Dateien bleiben außen vor.
          </p>
          <p class="mt-3">
            Ein Bild, das du nur in den Chat ziehst, kommt bei WP-Assistent nicht an. Leg es in einen freigegebenen Ordner.
          </p>
        </div>
        <div>
          <h3 class="flex items-center gap-3 text-2xl font-bold leading-tight">
            <UIcon name="i-lucide-link" class="size-6 shrink-0" />Von anderen Diensten
          </h3>
          <p class="mt-3">
            Entsteht ein Bild oder Video bei einem Dienst wie Higgsfield, gibt Claude den Link weiter. Dein Rechner lädt die
            Datei und bringt sie in die Mediathek.
          </p>
          <p class="mt-3">
            Erlaubt sind nur https-Links, keine Adressen in deinem eigenen Netz. Den Dienst selbst verbindest du direkt in
            Claude.
          </p>
        </div>
      </div>
      <h3 class="mt-12 text-2xl font-bold leading-tight">
        Diese Dateien gehen
      </h3>
      <dl class="mt-3 space-y-2">
        <div v-for="format in FORMATS" :key="format.kind" class="grid grid-cols-[6.5rem_minmax(0,1fr)] gap-4 sm:grid-cols-[11rem_minmax(0,1fr)] sm:gap-6">
          <dt class="text-muted">
            {{ format.kind }}
          </dt>
          <dd>{{ format.types }}</dd>
        </div>
      </dl>
      <p class="mt-4 max-w-[62ch]">
        Höchstens 200 MB pro Datei. SVG lehnt WordPress von sich aus ab. Auf Wunsch bekommt die Datei Titel, Alt-Text und
        Bildunterschrift oder wird zum Beitragsbild.
      </p>
    </PageSection>

    <PageSection id="sicherheit" title="Was deine Seiten schützt">
      <ul class="space-y-10">
        <li v-for="item in SAFETY" :key="item.title">
          <h3 class="text-2xl font-bold leading-tight">
            {{ item.title }}
          </h3>
          <p class="mt-2 max-w-[62ch]">
            {{ item.text }}
          </p>
          <CodeBlock v-if="item.command" :code="item.command" class="mt-4" />
        </li>
      </ul>
    </PageSection>

    <PageSection id="grenzen" title="Was du vorher wissen solltest" paper>
      <ul class="space-y-8">
        <li v-for="item in LIMITS" :key="item.title">
          <h3 class="text-2xl font-bold leading-tight">
            {{ item.title }}
          </h3>
          <p class="mt-2 max-w-[62ch]">
            <RichText :text="item.text" />
          </p>
        </li>
      </ul>
    </PageSection>
  </div>
</template>
