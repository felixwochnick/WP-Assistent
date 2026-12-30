# Alle Agenten, neues Aussehen

Stand: 2026-12-30. Status: freigegeben (Richtung A). Ergänzt die
[Projektbeschreibung](2026-12-30-wp-assistant-design.md) und ersetzt dort, was nur Claude oder das Schlüsselbrett betrifft.

## Anlass

Rückmeldung zur Version 0.1.0:

1. App und Website sehen nicht professionell aus. Das Schlüsselbrett ist verspielt und zeigt wenig.
2. Alle gängigen Agenten sollen damit arbeiten können, nicht nur Claude (ChatGPT Desktop, Codex, Cursor usw.).
3. Gedacht ist die App für B2B (Agenturen, Freelancer) und für Selbstanwender. Beide kennen sich mit WordPress und Design
   schon aus.

## Aussehen

**Gewählt: A, Übersicht.** Eine Tabelle aller Seiten, hell und ruhig, eine Akzentfarbe. Farbe gibt es sonst nur dort, wo
jemand hinsehen muss.

*Verworfen:* **B, Arbeitsplatz** (Liste und Seite nebeneinander, dunkler Rahmen): schneller bei einzelnen Seiten, aber ohne
Vergleich über alle. *Verworfen:* das Schlüsselbrett neu einfärben: Das Problem ist der geringe Inhalt pro Fläche.

| Baustein | Festlegung |
|----------|------------|
| Akzent | Petrol `#0b5d66`, dunkler `#084950`, Fläche `#e4f0f1`; tiefer Hintergrund der Website `#0b3b41` |
| Grau | Text `#10181b` / `#263238` / `#5b686e`, Linien `#e1e6e8` / `#cbd3d6`, Fläche `#f5f7f8`, Grund weiß |
| Achtung | Bernstein `#8a4b00` auf `#fdf0d9`, nur für „Live und Änderungen erlaubt“ |
| Fehler, Erfolg | `#a92a20`, `#1c7148` |
| Schrift | Instrument Sans, für Befehle JetBrains Mono |
| Zeichen | Eingabeaufforderung `>_` in einem petrolfarbenen Quadrat, kein Schlüsselanhänger |
| Dunkel | bleibt, mit denselben Rollen |

**Seiten** ist eine Tabelle: Seite mit Adresse, Umgebung, Zugriff, WordPress, Updates, letzte Sicherung, letzter Zugriff mit
Agent. Darüber Suche und Filter (Alle, Live, Test, Mit Updates, Änderungen erlaubt), darunter die letzten Befehle. In einem
schmalen Fenster fallen Spalten weg, die Seite rollt nie zur Seite.

**Eine Seite** zeigt oben die Eckdaten, dann den Zugriff, dann vier Reiter. Neu ist **Verlauf**: was Agenten hier getan haben,
mit „Stand davor“, solange die Sicherung noch da ist.

**Website:** Überschrift, was es tut, unterstützte Agenten, das echte Fenster. Danach Funktionen, Agenten, Sicherheit,
Einrichtung, Grenzen. Weiterhin kein Download-Knopf.

## Agenten

Der Dienst spricht MCP und ist für jeden Agenten gleich. Neu ist, dass die App ihn in mehr Programme eintragen kann.

| Agent | Eintrag |
|-------|---------|
| Claude Desktop | `claude_desktop_config.json` |
| Claude Code | über `claude mcp add` |
| ChatGPT und Codex | `~/.codex/config.toml`, gemeinsam für Desktop-App, Befehlszeile und Editor |
| Cursor | `~/.cursor/mcp.json` |
| GitHub Copilot | `~/.copilot/mcp-config.json`, für VS Code und Befehlszeile |
| Google Antigravity | `~/.gemini/config/mcp_config.json` |
| Gemini CLI | `~/.gemini/settings.json` |
| Zed | `settings.json`, mit Kommentaren |
| opencode | `opencode.json` |
| Cline | `cline_mcp_settings.json` |
| Devin (früher Windsurf) | `~/.config/devin/mcp_config.json` |
| Andere | Eintrag und Befehl zum Kopieren |

- In fremden Dateien ändert sich nur unser Eintrag. Alles andere bleibt Zeichen für Zeichen gleich, auch Kommentare. Eine
  Datei, die nicht sicher zu verstehen ist, wird nicht verändert.
- Agenten brechen lange Aufrufe oft nach einer Minute ab. Wo es eine Einstellung dafür gibt, setzt der Eintrag sie höher,
  weil eine Änderung mit Sicherung länger dauern kann.
- Das Protokoll nennt den Agenten. Das ist sein eigener Name aus der MCP-Anmeldung, also eine Auskunft und kein Beweis.

*Verworfen:* nur einen Text zum Kopieren anbieten. Jedes Programm hat ein anderes Format, und genau diese Handarbeit soll
die App abnehmen.

**Grenze:** In der ChatGPT-App funktionieren lokale Werkzeuge laut Nutzerberichten nur unter „Work“ und in Codex, nicht im
normalen Chat (openai/codex#38162, offen).

## Freigabe durch einen Menschen

Fast alle diese Agenten haben eine eigene Befehlszeile und könnten `wp-assistant site access … write` selbst aufrufen.
Deshalb gilt für die Befehlszeile:

- Bei Live-Seiten gehen Änderungen erlauben, als Test einordnen, eine Sicherung zurückspielen und die Sicherungen löschen
  nur mit einer Bestätigung in einem echten Terminal, nicht über eine Pipe und nicht mit `--yes`.
- Das gilt auch, wenn eine Seite als Test verbunden wird. Sonst könnte ein Agent dieselbe Live-Seite ein zweites Mal als
  Test verbinden. Als Live geht es ohne, dann ist sie nur lesbar.
- Ebenso für die Freigabe eines Ordners und einen neuen Fingerabdruck des Servers.
- In der Befehlszeile eines Agenten (erkennbar an Variablen wie `CLAUDECODE`, `CODEX_SANDBOX`, `CURSOR_AGENT`) werden sie
  abgelehnt.
- In der App bleibt alles wie bisher.

**Grenze:** Ein Agent mit den Rechten des Benutzers kann das absichtlich umgehen, zum Beispiel über die
Konfigurationsdatei. Die Hürde verhindert, dass es nebenbei passiert.

## Sprache

- „Agent“ statt „Claude“, außer es geht wirklich um Claude. „Live“ und „Test“ statt „Echte Seite“ und „Testseite“.
- WordPress-Wissen wird vorausgesetzt: SSH, WP-CLI, Plugin und Theme werden nicht erklärt.
- Es bleibt beim „du“.

## Fertig, wenn

1. sich jeder Agent der Tabelle verbinden und trennen lässt, ohne dass sich sonst etwas in seiner Datei ändert,
2. die Agenten, die es als freies Kommandozeilenprogramm gibt, den Eintrag in einem Container selbst anzeigen,
3. das Protokoll den Agenten nennt,
4. ein Agent eine Live-Seite über die Befehlszeile nicht freigeben kann,
5. App und Website in Richtung A gebaut und geprüft sind: hell, dunkel, breit, schmal, Barrierefreiheit.
