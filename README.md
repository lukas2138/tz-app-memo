# TZ-App Memo

Web-App zum Schreiben und Weitergeben von **Memos** nach der Vorlage „MEMO“ – als PDF (DIN A5 quer), Link oder QR-Code.
Alles läuft im Browser, kein Login, kein Server, keine Cloud.

**Aufruf:** https://memo.tz-lehrte.de/ (GitHub Pages)

## Funktionen

Die ausführliche Bedienungsanleitung steht in der App unter **„Anleitung“** (auf dem Handy „?“) (`anleitung.html`).
**Sie wird bei jeder Änderung der App mit angepasst** (siehe `CLAUDE.md`).

- **Aufbau wie Vorlage**: gelbes Zeichen mit Nummer im Kreis, Kasten „MEMO“ mit Betreff, Verfasser und Datum/Uhrzeit
  (`TThhmmMMMJJ`), darunter das Textfeld.
- **Nummer** zählt wie beim Schadenkonto hoch (höchste vorhandene Nummer + 1, im Entwurf änderbar).
- **Fertigstellen** setzt Datum/Uhrzeit (falls leer) und schreibt das Memo fest (Prüfsumme SHA-256).
- **PDF** (DIN A5 quer, Vektortext) nach Vorlage; der freie Rest wird nach dem Fertigstellen entwertet, lange Memos laufen auf
  Folgeblättern weiter. Die PDF enthält das Memo als eingebettete Datei `tz-memo.json` und lässt sich wieder einlesen.
- **Weitergabe**: PDF teilen (Teilen-Menü), Link, QR-Code (mehrteilig bei langen Memos), QR-Codes als PDF,
  Handy als QR-Scanner für den PC.
- **Übergabe an die Lagekarte** (`tz-app-lagekarte`): vorbereitet, aber **noch nicht verfügbar**, weil es die App noch nicht gibt
  (Issue #2). Vorgesehen wie bei `tz-app-meldung` → Einsatztagebuch: auf demselben Gerät, auf einem anderen Gerät mit kurzem Code
  und ohne Internet per QR-Code, Datei oder Handscanner.
- Helles/dunkles Layout, offline-fähig (PWA), Sicherung aller Memos als Datei.

## Aufbau

TypeScript (strict) mit [Vite](https://vite.dev/), Tests mit Vitest. GitHub Actions baut bei jedem Push auf `main`
und veröffentlicht `dist/` auf GitHub Pages (`.github/workflows/pages.yml`).
In den Repository-Einstellungen muss unter *Settings → Pages → Source* „GitHub Actions“ gewählt und als
*Custom domain* `memo.tz-lehrte.de` eingetragen sein (DNS: CNAME `memo` → `lukas2138.github.io`).

| Pfad | Inhalt |
|---|---|
| `index.html`, `src/style.css` | Oberfläche (Design wie TZ-App Meldung) |
| `anleitung.html` | Anleitung – bei jeder Änderung mitpflegen |
| `src/main.ts` | Bedienung |
| `src/memo.ts` | Fachlogik: Fertigstellen, Nummer, Prüfsumme, Zusammenführen |
| `src/pdf.ts` | PDF nach Vorlage (A5 quer) mit pdf-lib |
| `src/pdfdaten.ts` | Daten in der PDF einbetten/auslesen (gleichlautend mit tz-app-meldung) |
| `src/codec.ts` | Link/QR-Kodierung, Memodatei |
| `src/lagekarte.ts` | Übergabe an die Lagekarte (postMessage), Schalter `LAGEKARTE_VORHANDEN` |
| `src/kopplung.ts`, `src/geraete.ts` | Verbindung zur Lagekarte auf einem anderen Gerät (PeerJS/WebRTC) |
| `src/offline.ts`, `src/codeaustausch.ts` | Kopplung ohne Internet: Code bauen/lesen, anzeigen und einlesen |
| `src/fernscanner.ts` | Handy als QR-Scanner für den PC (PeerJS/WebRTC) |
| `src/qr.ts`, `src/qrleser.ts` | QR-Code erzeugen und lesen |
| `src/thema.ts`, `src/zeit.ts` | hell/dunkel, Zeitformate |
| `src/speicher.ts` | localStorage |
| `test/` | Tests |

```bash
npm ci
npm run dev        # Entwicklungsserver
npm test           # Tests
npm run build      # Typprüfung + Tests + Build nach dist/
```

Für einen lokalen Test der Übergabe: `VITE_LAGEKARTE_ADRESSE=http://localhost:5174/ npm run dev` (gibt die Übergabe frei).

## Lizenzen

- pdf-lib: MIT · PeerJS: MIT · fflate: MIT · qrcode-generator (Kazuhiko Arase): MIT · jsQR (Cosmo Wolfe): Apache 2.0
- Layout nach der Vorlage „MEMO“
