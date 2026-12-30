# WP-Assistent

Verbindet Claude mit deinen WordPress-Seiten: Plugins, Themes, Einstellungen, Benutzer, Inhalte und Medien. Das Programm
läuft auf deinem Rechner und arbeitet per SSH mit WP-CLI. Auf der Seite braucht es kein zusätzliches Plugin.

> **Vorabversion.** Alle Versionen `0.x.y` sind Pre-Releases. Bisher gibt es sie für Linux. Getestet ist sie mit WordPress
> in Docker, noch nicht bei einem Hoster. Nimm sie zuerst für eine Testseite.

## Was du brauchst

- Linux mit `ssh` und für Passwörter einen Schlüsselbund (GNOME, KDE) mit `secret-tool`
  (Debian/Ubuntu: `libsecret-tools`, Arch/Fedora: `libsecret`)
- eine WordPress-Seite mit SSH-Zugang und [WP-CLI](https://wp-cli.org), direkt auf dem Server oder in einem
  Docker-Container
- Claude Desktop oder Claude Code

## Einrichten

Das Programm liegt bei den [Releases](https://github.com/felixwochnick/WP-Assistent/releases) als Archiv. Entpacke es an
einen festen Ort, z. B. nach `~/.local/bin`.

**1. Seite verbinden**

```sh
# Anmeldung mit Passwort (es landet nur im Schlüsselbund)
wp-assistant site add "Meine Seite" --host ssh.example.org --user web123 --password --live

# Anmeldung mit SSH-Schlüssel, WordPress in einem Container
wp-assistant site add "Testseite" --host mein-server --user admin --container wordpress --test
```

Das Programm zeigt den Fingerabdruck des Servers. Vergleiche ihn mit der Angabe deines Hosters, bevor du ihn bestätigst.
WordPress und WP-CLI sucht es selbst. Gibst du weder `--live` noch `--test` an, fragt es, ob auf der Seite nichts verloren
gehen kann. Im Zweifel ist es eine echte Seite. Ändern kannst du das später mit `wp-assistant site kind meine-seite live`.

**2. Ordner für Bilder freigeben**

```sh
wp-assistant folder add ~/Bilder/Webseite
```

Claude kann nur Dateien aus freigegebenen Ordnern hochladen. Ein Bild, das du nur in den Chat ziehst, muss auch dort
liegen. Ergebnisse von Diensten wie Higgsfield lädt Claude über ihren Link.

**3. Claude verbinden**

```sh
# Claude Code
claude mcp add --scope user wp-assistant -- "$(command -v wp-assistant)" mcp-stdio

# Claude Desktop: diesen Eintrag in claude_desktop_config.json übernehmen, danach Claude neu starten
wp-assistant mcp-config
```

Dann zum Beispiel: „Leg auf der Testseite eine Seite ‚Über uns‘ an und nimm das Teamfoto als Beitragsbild.“

## Was geschützt ist

- **Echte Seiten** (`--live`) stehen auf „Nur lesen“, bis du Änderungen erlaubst:
  `wp-assistant site access meine-seite write`
- **Vor jeder Änderung** an einer echten Seite wird die Datenbank gesichert, auf deinem Rechner. Klappt das nicht, passiert
  nichts. Zurück geht es mit `wp-assistant backup list meine-seite` und `backup restore`.
- **Passwörter** liegen nur im Schlüsselbund. Claude, das Protokoll und die Konfiguration sehen sie nie.
- **Unbekannte Server** werden nie von selbst akzeptiert.
- **Protokoll:** `wp-assistant log` zeigt jeden Befehl.

## Was du wissen solltest

- Mit erlaubten Änderungen kann Claude alles, was dein SSH-Benutzer kann, auch PHP-Code ausführen. Bei einem Hosting-Paket
  betrifft das womöglich weitere Seiten im selben Paket.
- Lesen heißt nicht, dass nichts Vertrauliches dabei ist: Manche Plugins legen Zugangsdaten in den Einstellungen ab, die
  Claude lesen kann.
- Claude Code kann auf deinem Rechner selbst Befehle ausführen, also auch `wp-assistant site access … write`. Erlaube ihm
  Befehle mit `wp-assistant` nicht dauerhaft. Claude Desktop kann das nicht.
- Was Claude auf der Seite liest, geht an Anthropic. Kläre das, bevor du Seiten mit personenbezogenen Daten verbindest.
- Die Sicherung umfasst nur die Datenbank. Gelöschte Dateien bringt sie nicht zurück.

## Entwickeln

```sh
pnpm install
pnpm test              # ohne Netz und Docker
pnpm test:e2e          # gegen ein echtes WordPress in Docker, siehe dev/wordpress/README.md
pnpm build:companion   # ausführbare Datei, braucht ein offizielles Node 24 von nodejs.org
```

Projektbeschreibung: [docs/superpowers/specs](docs/superpowers/specs/2026-12-30-wp-assistant-design.md) ·
Lizenz: [MIT](LICENSE) · WordPress ist eine Marke der WordPress Foundation. Dieses Projekt gehört nicht zu ihr.
