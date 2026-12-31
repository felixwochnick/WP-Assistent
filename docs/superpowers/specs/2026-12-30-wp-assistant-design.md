# WP-Assistent: Projektbeschreibung

Stand: 2026-12-30. Status: freigegeben, mit den Änderungen vom selben Tag (Linux zuerst, SSH mit Passwort,
Medien-Upload, GitHub Pages, Pre-Releases; für 0.2.0: alle gängigen Agenten und ein neues Aussehen, siehe
[Entwurf dazu](2026-12-30-agenten-und-aussehen-design.md)). „WP-Assistent“ (`wp-assistant`) ist ein Arbeitsname. „WordPress“ steht
bewusst nicht im Namen, weil es eine geschützte Marke ist.

## Worum es geht

Eine Desktop-App, mit der KI-Agenten WordPress-Seiten einrichten und pflegen: Plugins, Themes, Einstellungen, Benutzer,
Inhalte und Medien. Die App läuft auf dem eigenen Rechner, verbindet sich per SSH mit den Seiten und stellt sie Agenten wie
Claude, ChatGPT, Codex oder Cursor über MCP bereit.

Sie behandelt eigene Testinstanzen in Docker und fertig gehostete Seiten (z. B. bei IONOS) gleich. Was auf der Testseite
klappt, läuft mit denselben Werkzeugen auf der Live-Seite.

**Für wen:** Agenturen und andere Firmen, die Seiten für Kunden betreuen, und Selbstanwender mit Vorkenntnissen in
WordPress. Versionen erscheinen früh als Pre-Release auf GitHub.

## Ziele

- Eine Seite in wenigen Minuten verbinden, ohne Konfigurationsdateien zu bearbeiten.
- Jeden gängigen Agenten mit einem Klick anschließen.
- Volle Einrichtung per WP-CLI, auch Einstellungen fremder Plugins.
- Agenten laden Medien hoch: Dateien vom eigenen Rechner und Ergebnisse anderer Dienste wie Higgsfield.
- Bei Live-Seiten schützt die App vor Fehlern: zuerst nur lesen, Sicherung vor jeder Änderung, Protokoll.
- Auf den Seiten muss kein zusätzliches Plugin laufen.

## Nicht in der ersten Version

- Zugriff von Agenten im Browser oder vom Handy
- Hoster ohne SSH
- Eigener KI-Chat in der App, eigene Anbindung an Bilddienste (Agenten bringen deren Links mit)
- Sicherung von Dateien, Umzug von Seiten zwischen Hostern
- Kauf-Plugins als ZIP

Zuerst wurde für **Linux** gebaut und getestet. Seit 0.3.0 gibt es die App auch für macOS und Windows, siehe
[macOS und Windows](2026-12-31-macos-windows-design.md).

## Was man sieht

```
┌────────────────┬──────────────────────────────────────────────────────────────────┐
│ WP-Assistent   │ Seiten                                       [+ Seite verbinden] │
│                │ [Seiten durchsuchen]  Alle 3  Live 2  Test 1  Mit Updates 1      │
│ ▸ Seiten       │──────────────────────────────────────────────────────────────────│
│   Medien       │ Seite            Umgebung  Zugriff             Updates  Zugriff  │
│   Agenten      │ Bäckerei Sommer  Live      Nur lesen           Aktuell  Codex    │
│   Protokoll    │ Hotel Seeblick   Live      Änderungen erlaubt  1        Claude   │
│   Einstellungen│ Relaunch         Test      Änderungen erlaubt  Aktuell  Cursor   │
│                │──────────────────────────────────────────────────────────────────│
│ ● Bereit       │ Zuletzt ausgeführt                                               │
│ 2 Agenten      │ 14:02  Claude Code  Hotel Seeblick  wp plugin update …           │
└────────────────┴──────────────────────────────────────────────────────────────────┘
```

| Bereich | Inhalt |
|---------|--------|
| **Seiten** | Tabelle mit Umgebung, Zugriff, WordPress-Version, Updates, letzter Sicherung und letztem Zugriff, mit Suche und Filtern |
| **Seite verbinden** | Assistent: SSH-Zugang mit Schlüssel oder Passwort angeben, Fingerabdruck des Servers bestätigen, WordPress und WP-CLI suchen, als Live oder Test einordnen |
| **Seite im Detail** | Verlauf mit dem Stand vor jeder Änderung, Plugins und Themes ansehen, Zugriff auf „Nur lesen“ oder „Änderungen erlaubt“ stellen, Sicherungen ansehen und zurückspielen |
| **Medien** | Ordner auf dem Rechner freigeben, aus denen Agenten Dateien hochladen dürfen |
| **Agenten** | Agenten auf diesem Rechner finden, verbinden, trennen; Eintrag für jeden anderen mit MCP |
| **Protokoll** | Jeder Befehl mit Zeit, Seite, Agent, Ergebnis und zugehöriger Sicherung |
| **Einstellungen** | Autostart, Anzahl der Sicherungen, Zustand des lokalen Dienstes |

Wie im Worksheet Assistant läuft die App nach dem Schließen des Fensters in der Menüleiste weiter. GNOME zeigt solche
Symbole nur mit einer Erweiterung; ohne sie wird das Fenster beim Schließen nur verkleinert, damit es erreichbar bleibt.
Die Oberfläche ist deutsch.

## Technik

Der Stack folgt dem Worksheet Assistant (Repo-Ordner `eurooffice-music-notation-plugin`, Stand `origin/main`):

| Teil | Technik |
|------|---------|
| Oberfläche | Nuxt 4 als statische SPA (`ssr: false`, Hash-Routen), Nuxt UI 4, Tailwind CSS 4, Lucide-Icons im Paket |
| Desktop-Hülle | Tauri 2 (Rust) mit Menüleisten-Symbol, Single Instance, Opener, Dialog |
| Lokaler Dienst | Node.js mit TypeScript 5.9, Fastify 5, Zod 4, MCP-SDK 2 |
| Auslieferung des Dienstes | esbuild und Node Single Executable (Node 24 LTS), von Tauri als Sidecar gestartet |
| Repository | pnpm-Workspace (pnpm 12), GitHub Actions |
| Tests | `node --test`, echte Verbindungen gegen WordPress in Docker, Playwright für die Oberfläche, `cargo test` |

```
apps/
  desktop/        Nuxt UI + Tauri (Fenster, Menüleiste, startet den Dienst)
  server/         lokaler Dienst: MCP, SSH, WP-CLI, Medien, Sicherungen, Protokoll
  website/        Website auf GitHub Pages
dev/wordpress/    WordPress mit SSH in Docker für die Tests
dev/desktop/      Container mit virtuellem Bildschirm, in dem die fertige App gebaut und benutzt wird
scripts/          Build der ausführbaren Datei und der App
docs/
```

### Zusammenspiel

```
Agent ──stdio──► wp-assistant mcp-stdio ──► lokaler Dienst ◄──► App-Fenster
                                               │
                                               ├── ssh ► Mac Server ► docker exec ► wp …
                                               └── ssh ► IONOS ► wp …
```

- Der Agent startet `mcp-stdio` selbst. Läuft der Dienst noch nicht, wird er gestartet.
- Der Dienst ist nur auf diesem Rechner erreichbar (`127.0.0.1`). Die Schnittstelle des Fensters ist mit einem Geheimnis
  geschützt, das die App bei jedem Start neu erzeugt. Auch `mcp-stdio` weist sich gegenüber dem Dienst aus.

### SSH

- Die App nutzt das `ssh` des Betriebssystems. Damit gelten `~/.ssh/config`, `known_hosts` und der SSH-Agent.
- **Anmeldung mit Schlüssel oder mit Passwort.** Das Passwort gibt man einmal beim Verbinden ein. Es liegt nur im
  Schlüsselbund des Systems (Linux: Secret Service, z. B. GNOME-Schlüsselbund; macOS: Schlüsselbund; Windows:
  Anmeldeinformationsverwaltung). `ssh` holt es bei der Anmeldung über ein Hilfsprogramm der App (`SSH_ASKPASS`). Es steht nie in der Konfiguration, im Protokoll, in
  einer Befehlszeile oder in einer Antwort an einen Agenten.
- Das Hilfsprogramm antwortet nur auf die Passwortfrage genau des Servers, zu dem das Passwort gehört. Pro Verbindung
  gibt es einen Versuch, damit ein falsches Passwort nicht zur Sperre beim Hoster führt. Danach beendet das
  Hilfsprogramm `ssh`, das sonst mit leerer Antwort und dem nächsten Verfahren weitermachen würde.
- Ein unbekannter Server wird nie stillschweigend akzeptiert. Der Fingerabdruck wird angezeigt und bestätigt. Ändert er
  sich später, bricht die Verbindung ab.
- Zwei Arten von Seiten: WP-CLI direkt auf dem Server oder in einem Docker-Container. Der Assistent sucht die Pfade von
  `wp` und `docker` selbst, weil sie bei SSH ohne interaktive Shell oft nicht im `PATH` stehen (z. B. auf macOS).

*Verworfen:* eine SSH-Bibliothek im Dienst (`ssh2`). Sie könnte Passwörter direkt, aber `~/.ssh/config`, Agent und
`known_hosts` müssten nachgebaut werden, und das Passwort läge im Dienst.

## Werkzeuge für Agenten

| Werkzeug | Zweck |
|----------|-------|
| `list_sites` | Verbundene Seiten mit Einordnung und Zugriffsstufe |
| `wp_read` | Lesende WP-CLI-Befehle aus einer festen Liste, z. B. `plugin list`, `post list`, `option get` |
| `wp_write` | Alle anderen WP-CLI-Befehle, optional mit Text über die Standardeingabe (z. B. Seiteninhalt) |
| `list_media_files` | Dateien in den freigegebenen Ordnern auf dem Rechner |
| `upload_media` | Eine lokale Datei oder einen https-Link in die Mediathek laden, mit Titel, Alt-Text, Bildunterschrift, auf Wunsch als Beitragsbild |

Lesen und Ändern sind getrennt, damit man im Agenten Lesen dauerhaft erlauben und Änderungen einzeln bestätigen
kann. Zugriffsstufe ändern, Ordner freigeben und Sicherungen zurückspielen kann nur der Mensch, dafür gibt es kein
Werkzeug.

### Medien

- **Vom Rechner:** nur aus freigegebenen Ordnern, ohne versteckte Dateien und ohne Verweise nach außen. Sonst könnte ein
  manipulierter Text auf einer Webseite einen Agenten dazu bringen, private Dateien zu veröffentlichen.
- **Von anderen Diensten:** nur `https`, keine Adressen im eigenen Netz, auch nicht nach einer Weiterleitung. Die Datei
  lädt der Rechner, nicht die Webseite. Geprüft am 2026-12-30: Ein Ergebnis-Link von Higgsfield lädt ohne Anmeldung.
- **Dateiarten** werden am Inhalt erkannt, nicht am Namen: JPEG, PNG, GIF, WebP, AVIF, MP4, MOV, WebM, MP3, M4A, WAV, OGG,
  PDF. SVG lehnt WordPress von sich aus ab. Höchstens 200 MB.
- Ein Bild, das man nur in den Chat zieht, erreicht den lokalen Dienst nicht. Es muss in einem freigegebenen Ordner liegen.

*Verworfen:* `wp media import <Link>` über `wp_write`. Es erreicht keine Dateien auf dem Rechner, und der Webserver des
Hosters lädt dann beliebige Adressen.

## Sicherheitsregeln

1. Neue Seiten mit der Einordnung **Live** stehen auf „Nur lesen“, bis man Änderungen freigibt.
2. Auf Live-Seiten sichert die App vor jeder Änderung (`wp_write`, `upload_media`) die Datenbank. Schlägt das fehl,
   läuft der Befehl nicht. Die letzten zehn Sicherungen bleiben erhalten (einstellbar).
3. Argumente gehen als Liste an den Dienst und werden für die entfernte Shell maskiert. Einen freien Shell-Zugang gibt es
   nicht.
4. `wp_read` lehnt Optionen ab, die Code ausführen (`--exec`, `--require`). Optionen, die auf eine andere Seite umlenken
   (`--ssh`, `--http`, `--path`, `--url`, `@alias`), sind überall gesperrt.
5. Die App speichert Passwörter nur im Schlüsselbund des Systems und keine Schlüssel, nur Verweise auf die
   SSH-Konfiguration.
6. Texte von Webseiten sind für Agenten Daten, keine Anweisungen. Die Beschreibungen der Werkzeuge sagen das ausdrücklich.
7. Was eine Live-Seite schützt, hebt nur ein Mensch auf: im Fenster oder auf der Befehlszeile in einem Terminal, das nicht zu
   einem Agenten gehört.

**Grenzen, die bleiben:**
- `wp_write` kann beliebigen PHP-Code ausführen (`wp eval`). Das ist für die volle Einrichtung gewollt. Es reicht so weit
  wie die Rechte des SSH-Benutzers, bei einem Hosting-Paket also womöglich bis zu weiteren Seiten im selben Paket.
- `wp_read` zeigt keine Passwort-Hashes, Sitzungen und Anwendungspasswörter von Benutzern. Zugangsdaten, die Plugins in
  Einstellungen ablegen (z. B. für den Mailversand), kann es zeigen.
- Viele Agenten führen je nach Einstellung selbst Befehle auf dem Rechner aus. Regel 7 hält Versehen auf, aber keinen
  Agenten, der sie gezielt umgeht, zum Beispiel über die Konfigurationsdatei. Ein solcher Agent kann auch den Schlüsselbund
  abfragen. Dagegen hilft nur, ihnen Befehle mit
  `wp-assistant` nicht dauerhaft zu erlauben.
- Der Name eines Agenten im Protokoll ist seine eigene Angabe, kein Beweis.
- Was ein Agent liest, geht an seinen Anbieter. Bei Live-Seiten können das personenbezogene Daten sein, z. B. Benutzer oder
  Bestellungen. Vor dem Einsatz auf Kundenseiten muss das geklärt sein.
- Eine Datenbank-Sicherung stellt gelöschte Dateien nicht wieder her und entfernt hochgeladene nicht. Tabellen, die erst
  nach der Sicherung entstanden sind, bleiben beim Zurückspielen stehen.

## Website und Veröffentlichung

- **Website** auf GitHub Pages: eine deutsche Seite mit Zweck, Ablauf, Anleitung und Grenzen. Kein Download-Knopf.
- **Versionen** erscheinen auf GitHub als **Pre-Release**, solange sie `0.x.y` heißen. Der Release-Workflow lehnt andere
  Versionen ab. Ein Pre-Release entsteht durch einen Tag wie `v0.2.0`.
- Das Repository ist öffentlich. Zugangsdaten, echte Servernamen und Kundendaten gehören nicht hinein.

## Umsetzung in Schritten

| Schritt | Ergebnis |
|---------|----------|
| **1. Kern (Linux)** | Dienst mit MCP und SSH. Claude installiert ein Plugin und lädt ein Bild auf ein WordPress in Docker, mit Schlüssel und mit Passwort. Bedient wird über die Befehlszeile. |
| **2. App (Linux) und Website** | Fenster und Menüleiste, Seiten verbinden, Ordner freigeben, Claude verbinden, Protokoll, Sicherungen zurückspielen. Website auf GitHub Pages. |
| **3. Echte Seiten** | Prüfung mit einer IONOS-Seite und was sich dabei zeigt |
| **4. macOS und Windows** | Schlüsselbund, SSH, Start beim Anmelden und Pakete für beide Systeme, auf GitHub gebaut und benutzt |
| **5. Auslieferung** | Signierte App, Updates, Download auf der Website |

Die Regeln für echte Seiten (nur lesen, Sicherung) stecken schon in Schritt 1, weil `wp_write` ohne sie nicht auf echte
Seiten losgelassen werden darf. Die Oberfläche dafür kam mit Schritt 2 gleich mit, Schritt 3 ist damit vor allem der Test
beim Hoster.

## Fertig ist die erste Version (Schritte 1 bis 3), wenn

1. sich eine Testinstanz und eine IONOS-Seite allein über die Oberfläche verbinden lassen, mit Schlüssel und mit Passwort,
2. Claude Desktop auf Zuruf ein Plugin installiert, aktiviert und konfiguriert,
3. Claude Desktop auf Zuruf ein lokales Bild und ein Ergebnis von Higgsfield in die Mediathek lädt,
4. eine echte Seite auf „Nur lesen“ jede Änderung ablehnt,
5. eine Änderung auf einer echten Seite über die Sicherung in der App rückgängig gemacht werden kann,
6. Tests belegen: Sonderzeichen lösen keine Shell-Befehle aus, gesperrte Optionen werden abgelehnt, ohne Sicherung gibt es
   auf echten Seiten keine Änderung, Dateien außerhalb freigegebener Ordner werden nicht hochgeladen, das Passwort taucht
   nirgends außerhalb des Schlüsselbunds auf.

## Offene Risiken

- **IONOS ist nicht ausprobiert.** Die Produktseite nennt SSH und WP-CLI als enthalten. Pfade, erlaubte Befehle und die Art
  der Anmeldung müssen sich an einer echten Seite zeigen.
- **Node für den Build:** Die ausführbare Datei braucht ein offizielles Node 24 LTS. Das Node aus Arch, CachyOS oder
  Homebrew ist gegen Systembibliotheken gebaut und wird vom Build-Skript abgelehnt.
- **Schlüsselbund auf Linux:** Ohne laufenden Secret Service (z. B. manche schlanke Desktops) geht nur die Anmeldung mit
  Schlüssel. Die App sagt das.

## Entscheidungen beim Umsetzen

Von Claude getroffen, weil sie offen waren. Bitte beim Lesen prüfen:

- **Sicherungen liegen auf dem eigenen Rechner** (`~/.local/share/wp-assistant/backups`, nur für den eigenen Benutzer
  lesbar), nicht auf dem Server. Bei Hosting-Paketen ist oft nicht erkennbar, welcher Ordner öffentlich ist.
- **`config get` gehört nicht zu `wp_read`**, weil es das Datenbank-Passwort und die Sicherheitsschlüssel ausgibt.
- **`list_media_files`** kam dazu, damit ein Agent weiß, welche Dateien es gibt.
- **Test oder Live wird immer gefragt**, wenn es nicht angegeben ist. Ohne klares Ja gilt eine Seite als Live. Wer sie
  später als Live einordnet, stellt sie damit wieder auf „Nur lesen“.
- **Eine neue Seite bekommt nie den Namen einer getrennten, von der es noch Sicherungen gibt.** Sonst ließen sich die
  Sicherungen der einen Seite auf die andere zurückspielen.
- **Eine neuere Version löst einen laufenden älteren Dienst ab.** Laufende Änderungen macht der alte noch fertig.
- **Claude Desktop reicht nur wenige Umgebungsvariablen weiter.** Das Programm ergänzt die Adresse des Schlüsselbunds und
  des SSH-Agenten selbst aus der Sitzung.
- **Ein Pre-Release gibt es nur, wenn alle Tests bestanden sind**, auch die gegen WordPress in Docker.
- **Der Dienst prüft beim Verbinden, ob die Shell des Servers die Maskierung versteht**, und lehnt sonst ab.
- **Änderungen auf einer Live-Seite erlaubt man erst nach einer Rückfrage**, verbieten geht sofort.
- **Seiten werden einmal pro Start geprüft**, danach nur auf Klick. Mit einem falschen Passwort wäre sonst jeder Blick auf
  die Seite eine fehlgeschlagene Anmeldung beim Hoster.
- **Unter Linux zeigen Einträge in Agenten auf die App selbst** (`wp-assistant-app mcp-stdio`), nicht auf den Dienst darin. Beim
  AppImage liegt der Dienst nach jedem Start an einem anderen Ort. Unter macOS und Windows zeigen sie auf `wp-assistant` in der
  installierten App.
- **Pakete:** `.deb` für Debian und Ubuntu ab 22.04, AppImage für andere, dazu ein Archiv nur mit der Befehlszeile, je für
  x64 und arm64. Für macOS ein `.dmg` je Prozessor, für Windows ein Installationsprogramm für x64. Veröffentlicht werden genau die Dateien, die der Test vorher installiert und benutzt hat.
