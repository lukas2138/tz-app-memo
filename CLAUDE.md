# Regeln für Änderungen an tz-app-memo

## Anleitung immer mitpflegen (verbindlich)

`anleitung.html` beschreibt die Nutzung und alle Möglichkeiten der App. **Bei jeder Änderung** an Funktionen,
Bedienung, Knopf- oder Feldbeschriftungen, Formaten, PDF-Ausgabe, Weitergabe/Einlesen, Übergabe an die Lagekarte,
Grenzen oder Verhalten **wird `anleitung.html` im selben Commit angepasst**. Die Anleitung darf nie etwas beschreiben, das es
nicht (mehr) gibt, und muss jede neue Funktion enthalten. Danach `README.md` auf Stimmigkeit prüfen.
`test/anleitung.test.ts` prüft, dass jeder Knopf der App in der Anleitung vorkommt.

Ausnahme: rein interne Änderungen ohne sichtbare Auswirkung (Refactoring, Tests, Build).

## Weitere Arbeitsweise

- Vom Nutzer im Chat genannte Issues als GitHub-Issue im Repo anlegen und mit `Fixes #n` im Commit schließen.
- Sprache in Oberfläche, Anleitung, Commits und Issues: Deutsch.
- `npm run build` (Typprüfung + Tests + Build) muss vor dem Push durchlaufen.
- Link und QR-Code verwenden die feste Adresse `https://memo.tz-lehrte.de/` (`src/codec.ts`, `APP_ADRESSE`).
- Grundsätze der App: Layout nach der Vorlage „MEMO“, DIN A5 quer; nur die Felder der Vorlage (Nummer im Kreis, Betreff, Verfasser,
  Datum/Uhrzeit, Text); die Nummer zählt wie in tz-app-schadenkonten hoch; fertiggestellte Memos sind unveränderlich; Daten bleiben lokal.
- `src/pdfdaten.ts` ist gleichlautend mit tz-app-meldung; der Name der eingebetteten Datei (`tz-memo.json`) steht in `src/codec.ts`.

## Schnittstelle zur App Lagekarte (`tz-app-lagekarte`, noch nicht vorhanden, Issue #2)

Nachgebildet nach der Übergabe tz-app-meldung → tz-app-einsatztagebuch. Bis die Lagekarte Memos annimmt, steht
`LAGEKARTE_VORHANDEN` in `src/lagekarte.ts` auf `false`; beide Knöpfe zeigen dann nur einen Hinweis.

- Jede Memo-PDF enthält die eingebettete Datei `tz-memo.json`: `{ format: 'tz-memo', version: 1, exportiert, memos: [Memo] }`
  (`src/codec.ts`, Felder in `src/typen.ts`).
- Neuer Tab: Memo öffnet `https://lagekarte.tz-lehrte.de/#memo-empfang`. Die Lagekarte meldet `{ art: 'tz-lagekarte-bereit' }` an
  `window.opener`, erhält `{ art: 'tz-memo', name, pdf }` und antwortet `{ art: 'tz-lagekarte-ergebnis', ok, text }`.
- Bereits geöffneter Tab: unsichtbares iframe `bruecke.html` der Lagekarte. Nachrichten: `tz-lagekarte-suchen`, `tz-memo` →
  `tz-lagekarte-bruecke-bereit`, `tz-lagekarte-tabs`, `tz-lagekarte-ergebnis`, `tz-lagekarte-keiner`.
- Anderes Gerät: `src/kopplung.ts` enthält auch die Empfangsseite (`CodeAngebot`, `LagekarteEmpfang`); die Lagekarte übernimmt die Datei
  samt `src/offline.ts` (`antwortErstellen`). Danach beide Fassungen gleich halten. Weitere Quellen in `APP_NAME` nur hinten anfügen.
- Kennungen sind bewusst andere als beim Einsatztagebuch (`tz-lagekarte-…`, Kennzeichen `TLA1`/`TLB1`), damit Codes nicht verwechselt werden.
  Ändert sich der Aufbau des Codes, die Ziffer im Kennzeichen erhöhen.
