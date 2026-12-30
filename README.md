# WP-Assistent

KI-Agenten pflegen deine WordPress-Seiten, du behältst die Kontrolle. WP-Assistent gibt Claude, ChatGPT, Codex, Cursor
und anderen Agenten über SSH und WP-CLI Zugriff auf deine eigenen Seiten und die deiner Kunden: Plugins, Themes,
Einstellungen, Benutzer, Inhalte und Medien. Du legst je Seite fest, was erlaubt ist. Die App läuft auf deinem Rechner, auf
der Seite braucht es kein zusätzliches Plugin.

> **Vorabversion.** Alle Versionen `0.x.y` sind Pre-Releases. Bisher gibt es sie für Linux. Getestet ist sie mit WordPress
> in Docker, noch nicht bei einem Hoster. Nimm sie zuerst für eine Testseite.

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="apps/website/public/fenster/seiten-dark.webp">
  <img src="apps/website/public/fenster/seiten-light.webp" alt="Das Fenster mit der Tabelle aller Seiten: Umgebung, Zugriff, WordPress-Version, Updates, letzte Sicherung und letzter Zugriff mit dem Namen des Agenten" width="880">
</picture>

## Was du brauchst

- Linux mit `ssh` und für Passwörter einen Schlüsselbund (GNOME, KDE) mit `secret-tool`
  (Debian/Ubuntu: `libsecret-tools`, Arch/Fedora: `libsecret`)
- eine WordPress-Seite mit SSH-Zugang und [WP-CLI](https://wp-cli.org), direkt auf dem Server oder in einem
  Docker-Container
- einen Agenten: Claude Desktop, Claude Code, ChatGPT und Codex, Cursor, GitHub Copilot, Google Antigravity, Gemini CLI,
  Zed, opencode, Cline, Devin oder jeden anderen, der lokale MCP-Server starten kann

## Einrichten

Bei den [Releases](https://github.com/felixwochnick/WP-Assistent/releases) liegen:

| Datei | Wofür |
|-------|-------|
| `.deb` | Debian und Ubuntu ab 22.04: `sudo apt install ./WP-Assistent_….deb` |
| `.AppImage` | andere Linux-Systeme: an einen festen Ort legen, ausführbar machen, starten |
| `.tar.gz` | nur die Befehlszeile, ohne Fenster |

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

Fast alles geht auch über die Befehlszeile, mit denselben Einstellungen. Nach der Installation des `.deb` heißt das Programm
`wp-assistant`, sonst entpacke das Archiv z. B. nach `~/.local/bin`.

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
- **Erlauben ist Sache eines Menschen.** Auf der Befehlszeile geht es nur mit deiner Bestätigung in einem Terminal, nicht aus
  der Shell eines Agenten. Das gilt für Änderungen an Live-Seiten, für Testseiten und Ordner, ebenso für das Zurückspielen und
  Löschen von Sicherungen. Ein Werkzeug dafür bekommen Agenten nicht.
- **Vor jeder Änderung** an einer Live-Seite wird die Datenbank gesichert, auf deinem Rechner. Klappt das nicht, passiert
  nichts. Zurückspielen kannst du sie in der App.
- **Passwörter** liegen nur im Schlüsselbund. Agenten, das Protokoll und die Konfiguration sehen sie nie.
- **Unbekannte Server** werden nie von selbst akzeptiert.
- **Protokoll:** Jeder Befehl steht darin, mit dem Agenten, auch die abgelehnten.

## Was du wissen solltest

- Mit erlaubten Änderungen kann ein Agent alles, was dein SSH-Benutzer kann, auch PHP-Code ausführen. Bei einem Hosting-Paket
  betrifft das womöglich weitere Seiten im selben Paket.
- Lesen heißt nicht, dass nichts Vertrauliches dabei ist: Manche Plugins legen Zugangsdaten in den Einstellungen ab, die
  ein Agent lesen kann.
- Viele Agenten können auf deinem Rechner selbst Befehle ausführen. Die Bestätigung im Terminal hält sie auf, aber nicht,
  wenn sie es darauf anlegen, zum Beispiel über die Konfigurationsdatei. Erlaube ihnen Befehle mit `wp-assistant` nicht
  dauerhaft.
- Das Protokoll nennt einen Agenten so, wie er sich selbst vorstellt. Das ist eine Auskunft, kein Beweis.
- Was ein Agent auf der Seite liest, geht an seinen Anbieter. Kläre das, bevor du Seiten mit personenbezogenen Daten
  verbindest.
- Die Sicherung umfasst nur die Datenbank. Gelöschte Dateien bringt sie nicht zurück.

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

Projektbeschreibung: [docs/superpowers/specs](docs/superpowers/specs/2026-12-30-wp-assistant-design.md) ·
Lizenz: [MIT](LICENSE) · WordPress ist eine Marke der WordPress Foundation. Alle Namen gehören ihren
Inhabern. Dieses Projekt gehört zu keinem von ihnen.
