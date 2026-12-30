# WordPress mit SSH für die Tests

```sh
pnpm wordpress:up      # startet alles und zeigt die Zugangsdaten
pnpm wordpress:down    # entfernt alles wieder
pnpm test:e2e          # startet, testet und räumt auf
```

Zwei Zugänge, wie es sie auch in echt gibt:

| Zugang | Wie |
|--------|-----|
| `web@127.0.0.1:2289` | wie ein Hosting-Paket: WP-CLI direkt auf dem Server, Anmeldung mit Schlüssel oder Passwort |
| `admin@127.0.0.1:2290` | wie ein eigener Server: WordPress in einem Container, `docker` liegt nicht im `PATH`, die Shell ist fish |

Alles lauscht nur auf `127.0.0.1`. Passwort und Schlüssel entstehen bei jedem Start neu. Der zweite Zugang steuert das
Docker dieses Rechners, deshalb gibt es ihn nur mit Schlüssel. Nach dem Testen `pnpm wordpress:down` ausführen.
