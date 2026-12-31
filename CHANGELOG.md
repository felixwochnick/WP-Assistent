# Änderungen

## 0.3.0

Jetzt auch für macOS und Windows.

- Pakete für Macs mit Apple-Chip und mit Intel-Prozessor (ab macOS 13.5) und für Windows 10 und 11 (x64)
- SSH-Passwörter liegen dort im Schlüsselbund von macOS oder in der Anmeldeinformationsverwaltung von Windows.
- Das Fenster schließen lässt die App in der Menüleiste oder im Infobereich der Taskleiste weiterlaufen. Start beim
  Anmelden geht auf allen Systemen.
- Agenten verbindet die App auch dort selbst. Unter Windows findet sie Claude Desktop an den alten und neuen Orten.
- Unter „Medien“ steht jetzt, wenn ein freigegebener Ordner fehlt oder das System den Zugriff verweigert.

**Erster Start:** Die Pakete sind nicht signiert, macOS und Windows halten die App deshalb auf.

- macOS: „Fertig“, dann Systemeinstellungen → Datenschutz & Sicherheit → „Dennoch öffnen“
- Windows: „Weitere Informationen“, dann „Trotzdem ausführen“. Mit eingeschalteter „Smart App Control“ startet sie nicht.

Getestet auf Rechnern von GitHub (macOS 15 mit beiden Prozessoren, Windows Server 2025, Ubuntu 22.04): installieren,
Seite mit Passwort verbinden, Agent verbinden, ändern, sichern, zurückspielen. Von Hand hat sie unter macOS und Windows
noch niemand benutzt, und bei einem Hoster ist sie noch nicht getestet.

Welche Datei? `aarch64.dmg` für Macs mit Apple-Chip, `x64.dmg` für Macs mit Intel-Prozessor, `x64-setup.exe` für Windows,
`.deb` für Debian und Ubuntu ab 22.04, `.AppImage` für andere Linux-Systeme, `.tar.gz` nur für die Befehlszeile unter Linux.
Bei Linux stehen `amd64` und `x64` für übliche PCs, `arm64` und `aarch64` für ARM-Rechner.

## 0.2.0

Alle gängigen Agenten, neues Aussehen.

- Elf Agenten verbindet die App selbst: Claude Desktop, Claude Code, ChatGPT und Codex, Cursor, GitHub Copilot, Google
  Antigravity, Gemini CLI, Zed, opencode, Cline und Devin. Für jeden anderen mit MCP gibt es einen Eintrag zum Kopieren.
- Seiten als Tabelle mit Umgebung, Zugriff, Updates, letzter Sicherung und letztem Zugriff, mit Suche und Filtern
- Verlauf je Seite: was ein Agent getan hat, mit dem Stand davor zum Zurückspielen
- Das Protokoll nennt den Agenten.
- Neue Befehle `wp-assistant agent list|connect|disconnect`
- **Geändert:** Auf der Befehlszeile bestätigt jetzt ein Mensch im Terminal: eine Seite als Test verbinden oder einordnen,
  Änderungen an einer Live-Seite erlauben, ihre Sicherungen zurückspielen oder löschen, einen Ordner freigeben und einen
  neuen Fingerabdruck. In Skripten geht das nicht mehr.
- „Echte Seite“ heißt jetzt „Live“.

Verbundene Seiten, Ordner und Sicherungen aus 0.1.0 bleiben. Liegt die App danach an einem anderen Ort, zum Beispiel weil
das AppImage anders heißt, klick unter „Agenten“ auf „Erneuern“.

Getestet mit WordPress in Docker, noch nicht bei einem Hoster. Die Einträge sind mit Claude Code, Codex, Copilot CLI,
Gemini CLI, opencode und Cline geprüft, die übrigen folgen der Dokumentation der Hersteller. Die Pakete sind nicht
signiert.

Welche Datei? `.deb` für Debian und Ubuntu ab 22.04, `.AppImage` für andere Linux-Systeme, `.tar.gz` nur für die
Befehlszeile. `amd64` und `x64` stehen für übliche PCs, `arm64` und `aarch64` für ARM-Rechner.

## 0.1.0

Erste Vorabversion, für Linux.

- App mit Fenster und Symbol in der Leiste: Seiten verbinden, Zugriff festlegen, Ordner freigeben, Claude verbinden,
  Sicherungen zurückspielen, Protokoll. Alles geht auch über die Befehlszeile.
- Seiten per SSH, mit Schlüssel oder mit Passwort aus dem Schlüsselbund, direkt oder in einem Docker-Container
- Werkzeuge für Claude: Seiten auflisten, ansehen, ändern, Medien vom Rechner oder über einen https-Link hochladen
- Echte Seiten: zuerst nur lesen, Sicherung der Datenbank vor jeder Änderung

Getestet mit WordPress in Docker, noch nicht bei einem Hoster. Die Pakete sind nicht signiert.

Welche Datei? `.deb` für Debian und Ubuntu ab 22.04, `.AppImage` für andere Linux-Systeme, `.tar.gz` nur für die
Befehlszeile. `amd64` und `x64` stehen für übliche PCs, `arm64` und `aarch64` für ARM-Rechner.
