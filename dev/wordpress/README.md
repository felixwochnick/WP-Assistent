# WordPress mit SSH für die Tests

```sh
pnpm wordpress:up      # startet alles und zeigt die Zugangsdaten
pnpm wordpress:down    # entfernt alles wieder
pnpm test:e2e          # startet, testet und räumt auf (läuft schon ein WordPress, nimmt es das und lässt es stehen)
pnpm test:e2e ssh      # nur die Dateien, deren Name so anfängt
pnpm test:e2e window   # das Fenster mit echtem Dienst, vorher: pnpm build:window
```

Die Tests laufen mit eigenem Schlüsselbund und eigenem Benutzerordner. Deine Einstellungen und Passwörter bleiben unberührt.
Die gepackte App prüft `dev/desktop/test.sh`.

Drei Zugänge, wie es sie auch in echt gibt:

| Zugang | Wie |
|--------|-----|
| `web@127.0.0.1:2289` | wie ein Hosting-Paket: WP-CLI direkt auf dem Server, Anmeldung mit Schlüssel oder Passwort |
| `web@127.0.0.1:2291` | derselbe Server, der die Passwortfrage selbst formuliert (`keyboard-interactive`) |
| `admin@127.0.0.1:2290` | wie ein eigener Server: WordPress in einem Container, `docker` liegt nicht im `PATH`, die Shell ist fish |

Alles lauscht nur auf `127.0.0.1`. Passwort und Schlüssel entstehen bei jedem Start neu. Der letzte Zugang steuert das
Docker dieses Rechners, deshalb gibt es ihn nur mit Schlüssel. Nach dem Testen `pnpm wordpress:down` ausführen.

## macOS und Windows

`runner.mjs` richtet dasselbe WordPress auf den Rechnern von GitHub ein: unter Windows mit diesem Docker-Aufbau in WSL, unter
macOS direkt mit fertigem PHP und MySQL und dem SSH-Server des Systems, ohne den Zugang mit Container. Es ändert den Rechner dafür
(Benutzer, Dienste) und läuft deshalb nur mit `CI=true`.
