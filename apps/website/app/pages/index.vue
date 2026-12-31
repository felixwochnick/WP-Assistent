<script setup lang="ts">
import { version } from '../../package.json'

const LEAD = 'Über WP-Assistent kommt dein Agent per SSH und WP-CLI auf deine Seiten und die deiner Kunden. Live-Seiten kann er zuerst nur lesen. Erlaubst du Änderungen, sichert die App vor jeder die Datenbank.'
const NAMES = ['Claude', 'ChatGPT', 'Codex', 'Cursor', 'GitHub Copilot']

const MEDIA = [
  { title: 'Von deinem Rechner', text: 'Nur aus Ordnern, die du freigibst. Versteckte Dateien bleiben außen vor. Ein Bild, das du nur in den Chat ziehst, kommt bei WP-Assistent nicht an.' },
  { title: 'Über einen https-Link', text: 'Entsteht ein Bild oder Video bei einem Dienst wie Higgsfield, gibt der Agent den Link weiter. Dein Rechner lädt die Datei und bringt sie in die Mediathek. Adressen in deinem eigenen Netz sind gesperrt.' },
  { title: 'Formate', text: 'Bilder als JPEG, PNG, GIF, WebP oder AVIF, Videos als MP4, MOV oder WebM, Ton als MP3, M4A, WAV oder OGG, Dokumente als PDF. Höchstens 200 MB pro Datei. SVG lehnt WordPress von sich aus ab.' },
  { title: 'Angaben', text: 'Titel, Alt-Text und Bildunterschrift, auf Wunsch gleich als Beitragsbild.' }
]

const AGENT_NOTES = [
  { title: 'Nur der eigene Eintrag', text: 'In den Dateien anderer Programme ändert die App nichts außer ihrem Eintrag. Die vorige Fassung bleibt daneben liegen, mit der Endung `.wp-assistant.bak`.' },
  { title: 'Der Name im Protokoll', text: 'Das Protokoll nennt jeden Agenten so, wie er sich selbst vorstellt. Prüfen kann WP-Assistent das nicht.' },
  { title: 'Einschränkung bei ChatGPT', text: 'In der ChatGPT-App funktionieren lokale Werkzeuge laut Nutzerberichten nur unter „Work“ und in Codex, nicht im normalen Chat.' }
]

const SAFETY = [
  { title: 'Änderungen erlaubst du von Hand', text: 'Änderungen an einer Live-Seite erlaubst du in der App. Auf der Befehlszeile verlangt WP-Assistent dafür eine Bestätigung in einem echten Terminal, ebenso für Testseiten, freigegebene Ordner und das Zurückspielen oder Löschen von Sicherungen. Erkennt er die Shell eines Agenten, lehnt er ab. Ein Werkzeug dafür bekommen Agenten nicht.' },
  { title: 'Sicherung vor jeder Änderung', text: 'Vor jeder Änderung einer Live-Seite wird ihre Datenbank auf deinem Rechner gesichert. Klappt das nicht, passiert auf der Seite nichts. Die letzten zehn Sicherungen je Seite bleiben, die Zahl kannst du ändern. Spielst du eine zurück, wird der aktuelle Stand vorher auch gesichert.' },
  { title: 'Protokoll', text: 'Jeder Befehl mit Zeit, Seite, Agent, Ergebnis und zugehöriger Sicherung. Abgelehnte Befehle stehen ebenfalls darin.' },
  { title: 'Passwort im Schlüsselbund', text: 'Ein SSH-Passwort liegt nur im Schlüsselbund deines Systems. WP-Assistent gibt es keinem Agenten und schreibt es weder ins Protokoll noch in die Konfiguration. Die Anmeldung mit SSH-Schlüssel geht genauso.' },
  { title: 'Bestätigter Server', text: 'Beim Verbinden zeigt die App den Fingerabdruck des Servers, und du bestätigst ihn. Ändert er sich später, bricht die Verbindung ab.' },
  { title: 'Läuft auf deinem Rechner', text: 'WP-Assistent braucht kein Plugin auf der Seite und ist nur auf deinem Rechner erreichbar. Zum Server geht es mit dem SSH-Programm deines Systems.' }
]

const LIMITS = [
  { title: 'Erlaubte Änderungen reichen so weit wie dein SSH-Benutzer', text: 'Ein Agent kann dann alles, was dieser Benutzer kann, auch PHP ausführen. Bei einem Hosting-Paket betrifft das womöglich weitere Seiten im selben Paket.' },
  { title: 'Die Bestätigung lässt sich absichtlich umgehen', text: 'Ein Agent, der auf deinem Rechner mit deinen Rechten läuft, käme zum Beispiel über die Konfigurationsdatei daran vorbei. Auch Passwörter im Schlüsselbund könnte er abfragen. Erlaube ihm Befehle mit `wp-assistant` deshalb nicht dauerhaft.' },
  { title: 'Was ein Agent liest, geht an seinen Anbieter', text: 'Das können personenbezogene Daten und Bestellungen sein oder Schlüssel, die ein Plugin in seinen Optionen ablegt. Kläre das, bevor du solche Seiten verbindest.' },
  { title: 'Gesichert wird nur die Datenbank', text: 'Gelöschte Dateien kommen damit nicht zurück, hochgeladene verschwinden nicht. Tabellen, die erst nach der Sicherung entstanden sind, bleiben stehen.' },
  { title: 'Testseiten werden nicht gesichert', text: 'Agenten dürfen sie sofort ändern. Ordne eine Seite, auf die es ankommt, deshalb immer als Live ein.' },
  { title: 'Nicht in dieser Version', text: 'Agenten im Browser oder auf dem Handy, Hoster ohne SSH, Umzug zu einem anderen Hoster und gekaufte Plugins als ZIP-Datei.' }
]

const NEEDS = [
  'macOS ab 13.5, Windows 10 oder 11 (x64) oder Linux, mit dem `ssh` des Systems',
  'Unter Linux für die Anmeldung mit Passwort: ein Schlüsselbund (GNOME, KDE) und `secret-tool`, im Paket `libsecret-tools` (Debian, Ubuntu) oder `libsecret` (Arch, Fedora)',
  'Eine WordPress-Seite mit SSH-Zugang und WP-CLI, direkt auf dem Server oder in einem Docker-Container',
  'Ein Agent aus der Liste oben'
]

const COMMANDS = `wp-assistant site add "Kanzlei" --host ssh.example.org --user web123 --password --live
wp-assistant site test kanzlei
wp-assistant folder add ~/Bilder/Webseiten
wp-assistant agent connect codex
wp-assistant log
wp-assistant help`

const STATUS = [
  { part: 'Linux', state: 'Vorhanden', text: 'Getestet mit WordPress in Docker, Anmeldung mit Schlüssel und mit Passwort.' },
  { part: 'macOS und Windows', state: 'Neu', text: 'Automatisch getestet, von der Installation bis zum Zurückspielen einer Sicherung. Mit Claude Desktop, Codex oder Cursor selbst noch nicht ausprobiert.' },
  { part: 'Signierte Pakete', state: 'Offen', text: 'macOS und Windows halten die App beim ersten Start auf. Die Anleitung im Repository beschreibt, wie du sie öffnest.' },
  { part: 'Seiten bei einem Hoster', state: 'Nicht getestet', text: 'Eine Prüfung ist geplant.' }
]
</script>

<template>
  <div>
    <section aria-labelledby="top-title">
      <UContainer>
        <div class="grid items-end gap-y-6 pb-10 pt-12 lg:grid-cols-[13fr_7fr] lg:pt-16">
          <h1 id="top-title" class="text-wrap! lg:pr-10">
            <span class="whitespace-nowrap">WordPress-Seiten</span> mit Claude, Codex oder Cursor pflegen
          </h1>
          <div class="max-w-[60ch]">
            <p class="text-lg leading-7">
              <RichText :text="LEAD" />
            </p>
            <div class="mt-5 flex flex-wrap items-center gap-x-5.5 gap-y-3 text-base">
              <a href="#einrichtung" class="button">Einrichtung ansehen</a>
              <a href="#sicherheit" class="link py-1.5">So sind Seiten geschützt</a>
            </div>
          </div>
        </div>

        <div class="flex flex-wrap items-baseline gap-x-6 gap-y-1.5 border-t border-default pb-5.5 pt-4.5 text-base xl:gap-x-8.5">
          <p class="text-muted max-sm:w-full">
            Arbeitet mit
          </p>
          <ul class="contents">
            <li v-for="name in NAMES" :key="name" class="font-semibold text-highlighted">
              {{ name }}
            </li>
          </ul>
          <p class="text-muted">
            und weiteren mit MCP
          </p>
          <p class="max-sm:mt-2 max-sm:w-full xl:ml-auto">
            <a href="#stand" class="link font-medium!">Vorabversion {{ version }} für macOS, Windows, Linux</a>
          </p>
        </div>
      </UContainer>

      <figure class="band pb-6 pt-8 lg:pb-9 lg:pt-11">
        <UContainer>
          <ThemedShot name="seiten" whole alt="Das Fenster von WP-Assistent mit der Tabelle aller Seiten: Umgebung Live oder Test, Zugriff nur lesen oder Änderungen erlaubt, WordPress-Version, Updates, letzte Sicherung und letzter Zugriff mit dem Namen des Agenten." />
          <figcaption class="mt-4 text-[0.9375rem] text-muted">
            Die Übersicht aller Seiten, hier mit Beispieldaten.
          </figcaption>
        </UContainer>
      </figure>
    </section>

    <PageSection
      id="funktionen"
      title="Was du Agenten auftragen kannst"
      text="Du schreibst wie gewohnt mit deinem Agenten. Er führt den Auftrag mit WP-CLI auf dem Server aus, bei gehosteten Seiten genauso wie in Docker."
    >

      <div class="mt-10 lg:mt-14">
        <WorkTable />
        <p class="mt-4 max-w-[72ch] text-[0.9375rem] text-muted">
          Vereinfachte Beispiele. Welcher Befehl passt, entscheidet der Agent. Was wirklich gelaufen ist, steht im Protokoll.
        </p>
      </div>

      <div class="mt-16 lg:mt-24">
        <ThemedShot name="seite" whole :height="650" alt="Das Fenster mit einer einzelnen Live-Seite: Eckdaten, der Schalter zwischen „Nur lesen“ und „Änderungen erlaubt“ und der Verlauf. Zu Änderungen gibt es die Schaltfläche „Stand davor“." />
        <div class="mt-7 grid gap-y-7 lg:grid-cols-[7fr_6fr_7fr]">
          <div class="max-w-[60ch] lg:pr-15">
            <h3>Verlauf je Seite</h3>
            <p class="mt-1.5">
              Was Agenten auf einer Seite getan haben, mit Zeit, Agent und Befehl.
            </p>
          </div>
          <div class="max-w-[60ch] lg:pr-15">
            <h3>Stand davor</h3>
            <p class="mt-1.5">
              Bei Live-Seiten führt jede Änderung zur Sicherung von unmittelbar davor, solange es sie noch gibt.
            </p>
          </div>
          <div class="max-w-[60ch]">
            <h3>Protokoll über alle Seiten</h3>
            <p class="mt-1.5">
              Jeder Befehl von jedem Agenten, auch was abgelehnt wurde oder fehlgeschlagen ist.
            </p>
          </div>
        </div>
      </div>

      <div class="mt-16 lg:mt-24">
        <h3 class="mb-4 text-[1.375rem]!">
          Medien hochladen
        </h3>
        <FactRows :rows="MEDIA" />
      </div>
    </PageSection>

    <PageSection
      id="agenten"
      title="Agenten verbinden"
      ground="muted"
      text="Die App trägt WP-Assistent als lokalen MCP-Server in deine Agenten ein. Sie starten ihn danach selbst, auch wenn das Fenster zu ist. Rechte legst du je Seite fest, sie gelten für alle Agenten."
    >

      <AgentTable class="mt-10 lg:mt-14" />

      <div class="mt-14 grid gap-y-8 lg:mt-20 lg:grid-cols-[13fr_7fr]">
        <div class="lg:pr-15">
          <ThemedShot name="agenten" :height="700" alt="Das Fenster mit der Liste der Agenten: oben die auf diesem Rechner gefundenen, verbunden oder nicht verbunden, darunter weitere und der Eintrag zum Kopieren." />
        </div>
        <div class="max-w-[60ch] space-y-6">
          <div v-for="note in AGENT_NOTES" :key="note.title">
            <h3>{{ note.title }}</h3>
            <p class="mt-1.5">
              <RichText :text="note.text" />
            </p>
          </div>
        </div>
      </div>
    </PageSection>

    <PageSection
      id="sicherheit"
      title="Live-Seiten sind zuerst nur lesbar"
      ground="band"
      text="Du ordnest jede Seite als Test oder Live ein und legst den Zugriff fest. Daraus ergibt sich, was ein Agent darf."
    >
      <AccessMatrix class="mt-10 lg:mt-14" />
    </PageSection>

    <section aria-labelledby="schutz-title" class="py-16 lg:py-24">
      <UContainer>
        <h2 id="schutz-title" class="text-[1.375rem]! tracking-[-0.01em]!">
          Wie das durchgesetzt wird
        </h2>
        <FactRows class="mt-5" :rows="SAFETY" />
        <p class="mt-6">
          Wo dieser Schutz aufhört, steht unter <a href="#grenzen" class="link">Grenzen und Risiken</a>.
        </p>
      </UContainer>
    </section>

    <PageSection
      id="grenzen"
      title="Grenzen und Risiken"
      ground="muted"
      text="Geh diese Punkte durch, bevor du Seiten von Kunden verbindest."
    >
      <ul class="mt-10 grid gap-y-9 lg:mt-14 lg:grid-cols-[7fr_6fr_7fr] lg:gap-y-12">
        <li v-for="limit in LIMITS" :key="limit.title" class="max-w-[60ch] lg:pr-15 lg:nth-[3n]:pr-0">
          <h3>{{ limit.title }}</h3>
          <p class="mt-1.5">
            <RichText :text="limit.text" />
          </p>
        </li>
      </ul>
    </PageSection>

    <PageSection
      id="einrichtung"
      title="Einrichtung"
      text="Die Schritte in der App sind unter macOS, Windows und Linux gleich. Fang mit einer Testseite an."
    >

      <div class="mt-10 grid gap-y-12 lg:mt-14 lg:grid-cols-[7fr_13fr]">
        <div class="self-start lg:sticky lg:top-[calc(var(--ui-header-height)+2rem)] lg:pr-15">
          <h3>Voraussetzungen</h3>
          <ul class="mt-3 max-w-[60ch] divide-y divide-default border-y border-default text-base">
            <li v-for="need in NEEDS" :key="need" class="py-3">
              <RichText :text="need" />
            </li>
          </ul>
        </div>

        <ol class="steps">
          <li>
            <h3>App besorgen</h3>
            <p>
              Einen Download gibt es hier noch nicht. Vorabversionen erscheinen im <a :href="REPO" class="link">Repository</a>.
              Dort steht auch, wie du sie unter macOS und Windows zum ersten Mal öffnest. Sie sind nicht signiert, deshalb
              halten beide Systeme sie auf.
            </p>
          </li>
          <li>
            <h3>Seite verbinden</h3>
            <p>
              <RichText text="Gib den SSH-Zugang an und vergleiche den Fingerabdruck des Servers mit der Angabe deines Hosters, bevor du ihn bestätigst. WordPress und WP-CLI sucht die App selbst. Zum Schluss ordnest du die Seite als Test oder Live ein." />
            </p>
            <ThemedShot class="mt-6" name="verbinden" :height="640" alt="Das Fenster beim Verbinden einer Seite: Name, SSH-Server, Benutzer, Port und Anmeldung, danach die Schritte „Server bestätigen“ und „WordPress“." />
          </li>
          <li>
            <h3>Ordner freigeben</h3>
            <p>Unter „Medien“ wählst du die Ordner, aus denen Agenten Dateien hochladen dürfen.</p>
          </li>
          <li>
            <h3>Agent verbinden</h3>
            <p>
              Klick unter „Agenten“ auf „Verbinden“. Läuft der Agent gerade, starte ihn neu, damit er den Eintrag liest.
            </p>
          </li>
          <li>
            <h3>Ersten Auftrag geben</h3>
            <p>
              <RichText text="Zum Beispiel: „Welche Plugins haben auf der Testseite Updates? Aktualisiere sie und sag mir, was sich geändert hat.“" />
            </p>
          </li>
        </ol>
      </div>

      <div class="mt-16 grid gap-y-5 lg:mt-24 lg:grid-cols-[7fr_13fr]">
        <div class="max-w-[60ch] lg:pr-15">
          <h3>Ohne Fenster</h3>
          <p class="mt-1.5">
            <RichText text="Fast alles geht auch auf der Befehlszeile, mit denselben Einstellungen. Ohne `--live` fragt das Programm, ob es eine Testseite ist." />
          </p>
        </div>
        <CodeBlock :code="COMMANDS" />
      </div>
    </PageSection>

    <PageSection
      id="stand"
      title="Stand des Projekts"
      class="border-t border-default"
      :text="`Aktuell ist Version ${version}. Alles vor 1.0 ist eine Vorabversion.`"
    >
      <dl class="mt-10 border-t border-accented">
        <div v-for="item in STATUS" :key="item.part" class="grid gap-y-0.5 border-b border-default py-3.5 lg:grid-cols-[7fr_6fr_7fr]">
          <dt class="font-semibold text-highlighted lg:pr-15">
            {{ item.part }}
          </dt>
          <dd>{{ item.state }}</dd>
          <dd class="max-w-[60ch] text-muted">
            {{ item.text }}
          </dd>
        </div>
      </dl>
    </PageSection>
  </div>
</template>

<style scoped>
/* The order matters here, so the steps are numbered. */
.steps {
  counter-reset: step;
}

.steps > li {
  counter-increment: step;
  position: relative;
  padding: 0 0 2.25rem 3rem;
}

.steps > li:last-child {
  padding-bottom: 0;
}

.steps > li::before {
  content: counter(step);
  position: absolute;
  left: 0;
  color: var(--link);
  font-size: 1.1875rem;
  font-weight: 600;
  line-height: 1.4;
  font-variant-numeric: tabular-nums;
}

.steps p {
  max-width: 68ch;
  margin-top: 0.375rem;
}
</style>
