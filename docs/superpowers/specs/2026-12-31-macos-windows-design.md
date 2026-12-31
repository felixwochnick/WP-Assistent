# WP-Assistent für macOS und Windows

Stand: 2026-12-31. Auftrag: „Ich möchte dass du die Anwendung auch für mac OS, Windows als Vorabversion baust“.
Ergänzt die [Projektbeschreibung](2026-12-30-wp-assistant-design.md).

## Ziel

- Dieselbe App mit Fenster, Symbol in der Leiste, Befehlszeile und Agenten auf macOS und Windows
- Pakete als Pre-Release auf GitHub, gebaut und geprüft ohne eigenen Mac oder Windows-PC
- Linux ändert sich nicht.

**Nicht dabei:** Signatur und Beglaubigung (kosten Geld und brauchen ein Konto auf den Namen des Herausgebers), Updates aus
der App, Homebrew, winget und Microsoft Store, Windows auf ARM als eigenes Paket, Download auf der Website.

## Was je System anders ist

| Teil | Linux | macOS | Windows |
|------|-------|-------|---------|
| Passwörter | Secret Service über `secret-tool` | Schlüsselbund über `security` | Anmeldeinformationsverwaltung über die App (`credential get\|set\|delete`) |
| `ssh` | vom System | vom System | OpenSSH von Windows |
| Eine Verbindung für mehrere Befehle | ja (`ControlMaster`) | ja | nein, das kann OpenSSH dort nicht. Jeder Befehl meldet sich neu an. |
| Daten | `~/.config`, `~/.local/share` | `~/Library/Application Support/wp-assistant` | `%USERPROFILE%\.wp-assistant` |
| Start beim Anmelden | Datei in `autostart` | LaunchAgent | Eintrag unter `Run` in der Registrierung |
| Paket | `.deb`, `.AppImage` | `.dmg` je Prozessor | Installationsprogramm für den eigenen Benutzer |

**Warum der eigene Ordner unter Windows:** Kommt ein Agent aus dem Microsoft Store, leitet Windows alles um, was von ihm
gestartete Programme nach `AppData` schreiben. App und Agent sähen dann verschiedene Einstellungen.

**Claude Desktop unter Windows** hat seine Dateien schon zweimal verschoben. WP-Assistent trägt sich nur an einem Ort ein,
den es schon gibt, und legt dort nie einen Ordner an.

**macOS:** Startet jemand die App aus dem Disk-Image, sagt sie das und beendet sich. Der Eintrag in den Agenten würde sonst auf
ein Image zeigen, das nach dem Auswerfen fehlt.

**Beenden unter macOS:** Startet macOS die App beim Anmelden, beendet es mit ihr auch alles, was sie gestartet hat. Damit
eine laufende Änderung noch fertig wird, steht im LaunchAgent `AbandonProcessGroup`.

**Windows:** Läuft das Programm bei einem Update noch für einen Agenten, benennt das Installationsprogramm die alte Datei um,
statt abzubrechen. Laufende Aufträge macht sie zu Ende.

## Ohne Signatur

Beide Systeme halten die App beim ersten Start auf. README und Release-Text beschreiben die Schritte. Unter macOS ist die App
„ad hoc“ signiert, weil Programme auf Apple-Chips sonst gar nicht starten. Jede Version gilt dort als neues Programm, also
fragt macOS nach einem Update wieder nach dem Zugriff auf Ordner.

## Wie geprüft wird

GitHub Actions baut die Pakete, installiert sie auf einem frischen Rechner und benutzt sie:

- **Unit-Tests** und Rust-Prüfung auf allen drei Systemen
- **Installierte App gegen ein echtes WordPress:** Seite mit Schlüssel und mit Passwort verbinden, lesen, ändern, sichern,
  zurückspielen, Medien hochladen
- **Fenster:** unter Windows wird es bedient. Unter macOS gibt es dafür keine Schnittstelle: Dort zeigen Bildschirmfotos,
  was zu sehen ist, und der Rest läuft über den Dienst dahinter.

WordPress läuft unter Windows im selben Docker-Aufbau wie unter Linux, in WSL. Unter macOS startet Docker auf den Rechnern von
GitHub nicht zuverlässig, also laufen PHP, MySQL und WP-CLI dort direkt (`dev/wordpress/runner.mjs`).

**Nicht geprüft:** „Dennoch öffnen“ unter macOS (die Meldung davor erscheint wie in der README beschrieben), der Hinweis von
Windows beim ersten Start, das Symbol in der Leiste mit der Maus, die Auswahl von Ordnern im Dialog des Systems, Claude Desktop
und die anderen Agenten selbst, Windows 10 und 11 als solche (geprüft wird Windows Server 2025).
