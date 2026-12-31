# WP-Assistent

Mit WP-Assistent pflegst du WordPress-Seiten über Claude, ChatGPT, Codex, Cursor oder einen anderen KI-Agenten. Er kommt
per SSH und WP-CLI auf deine eigenen Seiten und die deiner Kunden und kümmert sich um Plugins, Themes, Einstellungen,
Benutzer, Inhalte und Medien. Live-Seiten kann er zuerst nur lesen. Die App läuft auf deinem Rechner, ein Plugin auf der
Seite ist nicht nötig.

> **Vorabversion** für macOS, Windows und Linux. Alle Versionen `0.x.y` sind Pre-Releases. Die Tests laufen gegen ein eigens
> aufgesetztes WordPress, noch nicht bei einem Hoster. Unter macOS und Windows gibt es bisher nur automatische
> Tests, mit einem Testprogramm anstelle des Agenten. Nimm die App zuerst für eine Testseite.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/website/public/fenster/seiten-dark.webp">
  <img src="apps/website/public/fenster/seiten-light.webp" alt="Das Fenster mit der Tabelle aller Seiten: Umgebung, Zugriff, WordPress-Version, Updates, letzte Sicherung und letzter Zugriff mit dem Namen des Agenten" width="880">
</picture>

## Was du brauchst

- macOS ab 13.5, Windows 10 oder 11 (x64) oder Linux
- das Programm `ssh` deines Systems. Fehlt es unter Windows, füge in den Einstellungen unter „Optionale Features“ den
  „OpenSSH-Client“ hinzu.
- unter Linux für Passwörter einen Schlüsselbund (GNOME, KDE) mit `secret-tool` (Debian/Ubuntu: `libsecret-tools`,
  Arch/Fedora: `libsecret`)
- eine WordPress-Seite mit SSH-Zugang und [WP-CLI](https://wp-cli.org), direkt auf dem Server oder in einem
  Docker-Container
- einen Agenten: Claude Desktop, Claude Code, ChatGPT und Codex, Cursor, GitHub Copilot, Google Antigravity, Gemini CLI,
  Zed, opencode, Cline, Devin oder jeden anderen, der lokale MCP-Server starten kann

## Einrichten

Bei den [Releases](https://github.com/felixwochnick/WP-Assistent/releases) liegen:

| Datei | Wofür |
|-------|-------|
| `_aarch64.dmg` | Mac mit Apple-Chip: öffnen, WP-Assistent auf „Applications“ ziehen, von dort starten |
| `_x64.dmg` | Mac mit Intel-Prozessor, sonst genauso |
| `_x64-setup.exe` | Windows, für deinen Benutzer, ohne Administratorrechte |
| `.deb` | Debian und Ubuntu ab 22.04: `sudo apt install ./WP-Assistent_….deb` |
| `.AppImage` | andere Linux-Systeme: an einen festen Ort legen, ausführbar machen, starten |
| `.tar.gz` | nur die Befehlszeile für Linux, ohne Fenster |

### Erster Start unter macOS und Windows

Die Pakete sind nicht signiert. Beide Systeme halten die App deshalb nach jeder neuen Version einmal auf. Prüfe vorher, ob
die Datei von der Release-Seite dieses Projekts kommt. Ihre Prüfsumme steht dort in `SHA256SUMS`.

- **macOS** meldet: „WP-Assistent“ nicht geöffnet. Klick auf „Fertig“ und öffne **Systemeinstellungen → Datenschutz &
  Sicherheit**. Dort steht unter „Sicherheit“ etwa eine Stunde lang der Knopf **Dennoch öffnen**. Bestätige mit deinem
  Passwort. Unter macOS 13 und 14 lautet die Meldung anders, der Weg ist derselbe. Nach einem Update fragt macOS auch wieder
  nach dem Zugriff auf Ordner wie „Schreibtisch“, „Dokumente“ oder „Downloads“.
- **Windows** meldet: Der Computer wurde durch Windows geschützt. Klick auf **Weitere Informationen** und dann auf
  **Trotzdem ausführen**. Ist „Smart App Control“ („Intelligente App-Steuerung“) eingeschaltet, startet die App gar nicht.
  Eine Ausnahme für einzelne Programme gibt es dort nicht.

Für ein Update beendest du unter macOS zuerst die App und die verbundenen Agenten und ersetzt sie dann im Ordner
„Programme“. Unter Windows startest du das neue Installationsprogramm. Es beendet die App selbst.

Dann in der App:

1. **Seite verbinden.** Du brauchst den SSH-Zugang. Die App zeigt den Fingerabdruck des Servers. Vergleiche ihn mit der
   Angabe deines Hosters, bevor du ihn bestätigst. WordPress und WP-CLI sucht sie selbst. Zum Schluss ordnest du
   die Seite als Live oder Test ein.
2. **Medien:** Gib einen Ordner frei, aus dem Agenten Bilder hochladen dürfen. Ein Bild, das du nur in den Chat ziehst,
   muss auch dort liegen. Ergebnisse von Diensten wie Higgsfield kommen über ihren Link auf die Seite.
3. **Agenten:** Die App zeigt, welche es auf deinem Rechner gibt. Ein Klick trägt WP-Assistent dort ein. Starte den Agenten
   danach neu. In ChatGPT geht es nach bisherigen Berichten nur unter „Work“ und in Codex, nicht im normalen Chat.

Dann zum Beispiel: „Leg auf der Testseite eine Seite ‚Über uns‘ an und nimm das Teamfoto als Beitragsbild.“

## Ohne Fenster

Fast alles geht auch über die Befehlszeile, mit denselben Einstellungen. Das Programm heißt `wp-assistant`:

| System | Wo es liegt |
|--------|-------------|
| macOS | in der App. Kurzer Name: `alias wp-assistant=/Applications/WP-Assistent.app/Contents/MacOS/wp-assistant` |
| Windows | bei der App. Kurzer Name in der PowerShell: `Set-Alias wp-assistant "$env:LOCALAPPDATA\WP-Assistent\wp-assistant.exe"` |
| Linux | nach dem `.deb` im `PATH`, sonst das Archiv z. B. nach `~/.local/bin` entpacken |

```sh
# Anmeldung mit Passwort (es landet nur im Schlüsselbund)
wp-assistant site add "Meine Seite" --host ssh.example.org --user web123 --password --live

# Anmeldung mit SSH-Schlüssel, WordPress in einem Container
wp-assistant site add "Testseite" --host mein-server --user admin --container wordpress --test

wp-assistant folder add ~/Bilder/Webseite        # Ordner für Bilder freigeben
wp-assistant agent list                          # welche Agenten es gibt und welche verbunden sind
wp-assistant agent connect codex
wp-assistant mcp-config                          # Eintrag für jeden anderen Agenten mit MCP
wp-assistant help
```

Gibst du `--live` nicht an, fragt das Programm, ob auf der Seite nichts verloren gehen kann. Nur dann ist sie eine Testseite.

## Was geschützt ist

- **Live-Seiten** stehen auf „Nur lesen“, bis du Änderungen erlaubst.
- **Änderungen erlaubst du von Hand.** Auf der Befehlszeile geht es nur mit deiner Bestätigung in einem Terminal, nicht aus
  der Shell eines Agenten. Das gilt für Änderungen an Live-Seiten, für Testseiten und Ordner, ebenso für das Zurückspielen und
  Löschen von Sicherungen. Ein Werkzeug dafür bekommen Agenten nicht.
- **Vor jeder Änderung** an einer Live-Seite wird die Datenbank gesichert, auf deinem Rechner. Klappt das nicht, passiert
  nichts. Zurückspielen kannst du sie in der App.
- **Passwörter** liegen nur im Schlüsselbund deines Systems (macOS: Schlüsselbund, Windows: Anmeldeinformationsverwaltung,
  Linux: GNOME oder KDE). WP-Assistent gibt sie keinem Agenten und schreibt sie weder ins Protokoll noch in die
  Konfiguration.
- **Unbekannte Server** werden nie von selbst akzeptiert.
- **Protokoll:** Jeder Befehl steht darin, mit dem Agenten, auch die abgelehnten.

## Was du wissen solltest

- Mit erlaubten Änderungen kann ein Agent alles, was dein SSH-Benutzer kann, auch PHP-Code ausführen. Bei einem Hosting-Paket
  betrifft das womöglich weitere Seiten im selben Paket.
- Lesen heißt nicht, dass nichts Vertrauliches dabei ist: Manche Plugins legen Zugangsdaten in den Einstellungen ab, die
  ein Agent lesen kann.
- Viele Agenten können auf deinem Rechner selbst Befehle ausführen. Die Bestätigung im Terminal hält sie auf, aber nicht,
  wenn sie es darauf anlegen, zum Beispiel über die Konfigurationsdatei. Auch Passwörter im Schlüsselbund kann ein solcher
  Agent abfragen. Erlaube ihnen Befehle mit `wp-assistant` nicht dauerhaft.
- Das Protokoll nennt einen Agenten so, wie er sich selbst vorstellt. Prüfen kann WP-Assistent das nicht.
- Was ein Agent auf der Seite liest, geht an seinen Anbieter. Kläre das, bevor du Seiten mit personenbezogenen Daten
  verbindest.
- Die Sicherung umfasst nur die Datenbank. Gelöschte Dateien bringt sie nicht zurück.

## Wo die Daten liegen

| System | Einstellungen, Protokoll und Sicherungen |
|--------|-------------------------------------------|
| macOS | `~/Library/Application Support/wp-assistant` |
| Windows | `%USERPROFILE%\.wp-assistant` |
| Linux | `~/.config/wp-assistant` und `~/.local/share/wp-assistant` |

Entfernst du die App, bleiben diese Ordner, die Passwörter im Schlüsselbund und die Einträge in deinen Agenten. Trenne
deshalb vorher die Seiten und die Agenten in der App, und schalte unter macOS und Linux den Start beim Anmelden aus. Das
Deinstallationsprogramm von Windows bietet „Lösche die Anwendungsdaten“ an. Das betrifft nur Zwischenspeicher des Fensters.
Den Ordner `.wp-assistant` mit den Sicherungen löschst du selbst.

## Entwickeln

```sh
pnpm install
pnpm --filter @wp-assistant/desktop dev     # das Fenster im Browser, mit simuliertem Dienst (?scenario=fresh, error …)
pnpm test                                   # der Dienst, ohne Netz und Docker
pnpm build:window && pnpm test:window       # das Fenster im Browser, braucht Chromium oder Chrome
pnpm test:e2e                               # gegen ein echtes WordPress in Docker, siehe dev/wordpress/README.md
pnpm test:e2e window                        # Fenster, Dienst und WordPress zusammen
pnpm build:companion && dev/agents/run.sh   # die Einträge mit den echten Programmen der Agenten, in einem Container

# Die fertige App, gebaut und benutzt in einem Container mit virtuellem Bildschirm
dev/desktop/run.sh pnpm build:desktop
pnpm wordpress:up && dev/desktop/run.sh dev/desktop/test.sh
```

Die Pakete für macOS und Windows baut GitHub Actions, installiert sie dort und benutzt sie mit einem echten WordPress
([ci.yml](.github/workflows/ci.yml)). Auf einem eigenen Mac oder Windows-PC baut sie `pnpm build:desktop`. Dafür brauchst du
Node 24 von nodejs.org und Rust, unter Windows außerdem die Visual Studio Build Tools.

Projektbeschreibung: [docs/superpowers/specs](docs/superpowers/specs/2026-12-30-wp-assistant-design.md) ·
Lizenz: [MIT](LICENSE) · WordPress ist eine Marke der WordPress Foundation. Alle Namen gehören ihren
Inhabern. Dieses Projekt gehört zu keinem von ihnen.
