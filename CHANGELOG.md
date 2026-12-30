# Änderungen

## 0.1.0 (unveröffentlicht)

Erste Vorabversion, für Linux.

- App mit Fenster und Symbol in der Leiste: Seiten verbinden, Zugriff festlegen, Ordner freigeben, Claude verbinden,
  Sicherungen zurückspielen, Protokoll. Alles geht auch über die Befehlszeile.
- Seiten per SSH, mit Schlüssel oder mit Passwort aus dem Schlüsselbund, direkt oder in einem Docker-Container
- Werkzeuge für Claude: Seiten auflisten, ansehen, ändern, Medien vom Rechner oder über einen https-Link hochladen
- Echte Seiten: zuerst nur lesen, Sicherung der Datenbank vor jeder Änderung

Getestet mit WordPress in Docker, noch nicht bei einem Hoster. Die Pakete sind nicht signiert.

Welche Datei? `.deb` für Debian und Ubuntu ab 22.04, `.AppImage` für andere Linux-Systeme, `.tar.gz` nur für die
Befehlszeile. `amd64` und `x64` stehen für übliche PCs, `arm64` und `aarch64` für ARM-Rechner.
