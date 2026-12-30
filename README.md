# WP-Assistent

Verbindet Claude mit deinen WordPress-Seiten: Plugins, Themes, Einstellungen, Benutzer, Inhalte und Medien. Die App
läuft auf deinem Rechner und arbeitet per SSH mit WP-CLI. Auf der Seite braucht es kein zusätzliches Plugin.

> **Vorabversion.** Alle Versionen `0.x.y` sind Pre-Releases. Bisher gibt es sie für Linux. Getestet ist sie mit WordPress
> in Docker, noch nicht bei einem Hoster. Nimm sie zuerst für eine Testseite.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/website/public/fenster/seiten-dark.webp">
  <img src="apps/website/public/fenster/seiten-light.webp" alt="Das Fenster mit vier Seiten als Schlüsselanhänger an einem Brett: Testseite, zwei echte Seiten nur zum Lesen, eine echte Seite mit erlaubten Änderungen" width="720">
</picture>

## Was du brauchst

- Linux mit `ssh` und für Passwörter einen Schlüsselbund (GNOME, KDE) mit `secret-tool`
  (Debian/Ubuntu: `libsecret-tools`, Arch/Fedora: `libsecret`)
- eine WordPress-Seite mit SSH-Zugang und [WP-CLI](https://wp-cli.org), direkt auf dem Server oder in einem
  Docker-Container
- Claude Desktop oder Claude Code

## Einrichten

Bei den [Releases](https://github.com/felixwochnick/WP-Assistent/releases) liegen:

| Datei | Wofür |
|-------|-------|
| `.deb` | Debian und Ubuntu ab 22.04: `sudo apt install ./WP-Assistent_….deb` |
| `.AppImage` | andere Linux-Systeme: an einen festen Ort legen, ausführbar machen, starten |
| `.tar.gz` | nur die Befehlszeile, ohne Fenster |

Dann in der App:

1. **Seite verbinden.** Du brauchst den SSH-Zugang. Die App zeigt den Fingerabdruck des Servers. Vergleiche ihn mit der
   Angabe deines Hosters, bevor du ihn bestätigst. WordPress und WP-CLI sucht sie selbst. Zum Schluss sagst du, ob es eine
   Testseite oder eine echte Seite ist.
2. **Medien:** Gib einen Ordner frei, aus dem Claude Bilder hochladen darf. Ein Bild, das du nur in den Chat ziehst, muss
   auch dort liegen. Ergebnisse von Diensten wie Higgsfield lädt Claude über ihren Link.
3. **Claude verbinden:** Ein Klick trägt WP-Assistent in Claude Desktop oder Claude Code ein. Starte Claude danach neu.

Dann zum Beispiel: „Leg auf der Testseite eine Seite ‚Über uns‘ an und nimm das Teamfoto als Beitragsbild.“

## Ohne Fenster

Alles geht auch über die Befehlszeile, mit denselben Einstellungen. Nach der Installation des `.deb` heißt das Programm
`wp-assistant`, sonst entpacke das Archiv z. B. nach `~/.local/bin`.

```sh
# Anmeldung mit Passwort (es landet nur im Schlüsselbund)
wp-assistant site add "Meine Seite" --host ssh.example.org --user web123 --password --live

# Anmeldung mit SSH-Schlüssel, WordPress in einem Container
wp-assistant site add "Testseite" --host mein-server --user admin --container wordpress --test

wp-assistant folder add ~/Bilder/Webseite        # Ordner für Bilder freigeben
wp-assistant mcp-config                          # Eintrag für claude_desktop_config.json
claude mcp add --scope user wp-assistant -- "$(command -v wp-assistant)" mcp-stdio    # Claude Code
wp-assistant help
```

Gibst du weder `--live` noch `--test` an, fragt das Programm, ob auf der Seite nichts verloren gehen kann. Im Zweifel ist es
eine echte Seite.

## Was geschützt ist

- **Echte Seiten** stehen auf „Nur lesen“, bis du Änderungen erlaubst.
- **Vor jeder Änderung** an einer echten Seite wird die Datenbank gesichert, auf deinem Rechner. Klappt das nicht, passiert
  nichts. Zurückspielen kannst du sie in der App.
- **Passwörter** liegen nur im Schlüsselbund. Claude, das Protokoll und die Konfiguration sehen sie nie.
- **Unbekannte Server** werden nie von selbst akzeptiert.
- **Protokoll:** Jeder Befehl steht darin, auch die abgelehnten.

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
pnpm --filter @wp-assistant/desktop dev     # das Fenster im Browser, mit simuliertem Dienst (?scenario=fresh, error …)
pnpm test                                   # der Dienst, ohne Netz und Docker
pnpm build:window && pnpm test:window       # das Fenster im Browser, braucht Chromium oder Chrome
pnpm test:e2e                               # gegen ein echtes WordPress in Docker, siehe dev/wordpress/README.md
pnpm test:e2e window                        # Fenster, Dienst und WordPress zusammen

# Die fertige App, gebaut und benutzt in einem Container mit virtuellem Bildschirm
dev/desktop/run.sh pnpm build:desktop
pnpm wordpress:up && dev/desktop/run.sh dev/desktop/test.sh
```

Projektbeschreibung: [docs/superpowers/specs](docs/superpowers/specs/2026-12-30-wp-assistant-design.md) ·
Lizenz: [MIT](LICENSE) · WordPress ist eine Marke der WordPress Foundation. Dieses Projekt gehört nicht zu ihr.
