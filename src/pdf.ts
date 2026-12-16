// PDF nach der Vorlage „MEMO“ (DIN A5 quer) mit pdf-lib – Vektortext, durchsuchbar.
// Die Koordinaten stammen aus der Vorlage (Bild 645 × 501 px, Ursprung = äußerer Rahmen). Die Vorlage ist etwas schmaler als
// A5 quer: Höhen und das Zeichen sind maßstäblich, der Kasten „MEMO“ und das Textfeld sind in die Breite gezogen.
// Das Memo wird zusätzlich als Datei „tz-memo.json“ eingebettet (siehe pdfdaten.ts).
// Ein leerer Entwurf ergibt einen leeren Vordruck zum Ausfüllen von Hand.

import { PDFDocument, StandardFonts, rgb, type PDFFont, type PDFPage } from 'pdf-lib';
import { PDF_DATEN_MEMO, dateiInhalt } from './codec';
import { festgeschrieben } from './memo';
import { datenEinbetten } from './pdfdaten';
import type { Memo } from './typen';
import { taktisch } from './zeit';

/** A5 quer in pt */
export const SEITE = { b: 595.28, h: 419.53 };
/** Vorlagen-Pixel → pt */
const K = 0.775;
/** Lage des äußeren Rahmens auf der Seite (pt, von oben links) */
const RAHMEN = { x: 20, y: 17, b: SEITE.b - 40, h: 490 * K };
/** Zeichen: gelbes Feld mit Balken oben und unten (pt, relativ zum Rahmen) */
const ZEICHEN = { x: 37 * K, y: 28 * K, b: 110 * K, h: 117 * K, balken: 5.5 * K };
const KREIS = { x: ZEICHEN.x + ZEICHEN.b / 2, y: 86 * K, r: 49.5 * K };
/** Kasten „MEMO“: vier Zeilen, die erste trägt die Überschrift */
const KOPF = { x: 188 * K, y: 9 * K, r: RAHMEN.b - 7 * K, u: 159 * K, zeile: 37.3 * K };
/** Textfeld */
const FELD = { x: 9 * K, y: 174 * K, r: RAHMEN.b - 7 * K, u: 481 * K };
const RAND = 8;
export const SCHRIFT_INHALT = 12;
const ZEILE = 15.6;
export const ZEILEN_JE_BLATT = Math.floor((FELD.u - FELD.y - 10) / ZEILE);
/** nutzbare Breite einer Zeile im Textfeld (pt) */
export const INHALT_BREITE = FELD.r - FELD.x - 2 * RAND;

const SCHWARZ = rgb(0, 0, 0);
const GELB = rgb(1, 1, 0);
const ENTWERTET = rgb(0.85, 0.85, 0.85);
const DUNKELGRAU = rgb(0.35, 0.35, 0.35);

interface Schriften {
  n: PDFFont;
  b: PDFFont;
  zeichen: Set<number>;
}

const ERSATZ: Record<string, string> = { '→': '->', '←': '<-', '⇒': '=>', '≥': '>=', '≤': '<=', '✓': 'v', '…': '...', '\t': '  ' };

/** Ersetzt Zeichen, die die PDF-Standardschrift nicht kennt (z. B. Emojis). */
function bereinigen(s: Schriften, text: string): string {
  let aus = '';
  for (const z of text.normalize('NFC')) {
    const cp = z.codePointAt(0) ?? 63;
    if (s.zeichen.has(cp)) aus += z;
    else aus += ERSATZ[z] ?? (cp < 32 ? '' : '?');
  }
  return aus;
}

export type Messen = (text: string, groesse: number) => number;

/** Bricht Text in Zeilen der Breite `breite` um; Zeilenumbrüche im Text bleiben erhalten, überlange Wörter werden geteilt. */
export function umbrechen(text: string, breite: number, messen: Messen, groesse: number): string[] {
  const zeilen: string[] = [];
  for (const absatz of text.replace(/\r\n?/g, '\n').split('\n')) {
    let zeile = '';
    for (const wort of absatz.split(/ +/)) {
      const kandidat = zeile ? zeile + ' ' + wort : wort;
      if (messen(kandidat, groesse) <= breite) {
        zeile = kandidat;
        continue;
      }
      if (zeile) zeilen.push(zeile);
      zeile = '';
      let rest = wort;
      while (messen(rest, groesse) > breite) {
        let n = rest.length - 1;
        while (n > 1 && messen(rest.slice(0, n), groesse) > breite) n--;
        zeilen.push(rest.slice(0, n));
        rest = rest.slice(n);
      }
      zeile = rest;
    }
    zeilen.push(zeile);
  }
  while (zeilen.length && !zeilen.at(-1)?.trim()) zeilen.pop();
  return zeilen;
}

/** Zeilen auf Blätter verteilen (mindestens ein Blatt) */
export function blaetterAufteilen(zeilen: string[]): string[][] {
  const blaetter: string[][] = [zeilen.slice(0, ZEILEN_JE_BLATT)];
  for (let i = ZEILEN_JE_BLATT; i < zeilen.length; i += ZEILEN_JE_BLATT) blaetter.push(zeilen.slice(i, i + ZEILEN_JE_BLATT));
  return blaetter;
}

/** Zeichnet in pt, gemessen von der oberen linken Ecke des äußeren Rahmens. */
class Zeichner {
  constructor(
    readonly page: PDFPage,
    readonly s: Schriften
  ) {}

  private x(x: number): number {
    return RAHMEN.x + x;
  }
  private y(y: number): number {
    return SEITE.h - RAHMEN.y - y;
  }

  text(t: string, x: number, y: number, groesse: number, fett = false, farbe = SCHWARZ): void {
    const b = bereinigen(this.s, t);
    if (b) this.page.drawText(b, { x: this.x(x), y: this.y(y), size: groesse, font: fett ? this.s.b : this.s.n, color: farbe });
  }

  breite(t: string, groesse: number, fett = false): number {
    return (fett ? this.s.b : this.s.n).widthOfTextAtSize(bereinigen(this.s, t), groesse);
  }

  textMitte(t: string, x: number, y: number, groesse: number, fett = false, farbe = SCHWARZ): void {
    this.text(t, x - this.breite(t, groesse, fett) / 2, y, groesse, fett, farbe);
  }

  textRechts(t: string, xr: number, y: number, groesse: number, fett = false, farbe = SCHWARZ): void {
    this.text(t, xr - this.breite(t, groesse, fett), y, groesse, fett, farbe);
  }

  /** Größte Schrift bis `groesse`, mit der der Text in die Breite passt */
  passend(t: string, maxBreite: number, groesse: number, kleinste: number, fett: boolean): number {
    let g = groesse;
    while (g > kleinste && this.breite(t, g, fett) > maxBreite) g -= 0.25;
    return g;
  }

  /** Kürzt mit „...“, wenn der Text auch in kleinster Schrift nicht passt */
  gekuerzt(t: string, maxBreite: number, groesse: number, fett: boolean): string {
    if (this.breite(t, groesse, fett) <= maxBreite) return t;
    const z = [...t];
    while (z.length && this.breite(z.join('') + '...', groesse, fett) > maxBreite) z.pop();
    return z.join('') + '...';
  }

  flaeche(x: number, y: number, r: number, u: number, farbe: ReturnType<typeof rgb>): void {
    this.page.drawRectangle({ x: this.x(x), y: this.y(u), width: r - x, height: u - y, color: farbe });
  }

  rahmen(x: number, y: number, r: number, u: number, staerke: number): void {
    this.page.drawRectangle({ x: this.x(x), y: this.y(u), width: r - x, height: u - y, borderColor: SCHWARZ, borderWidth: staerke });
  }

  linie(x1: number, y1: number, x2: number, y2: number, staerke: number): void {
    this.page.drawLine({ start: { x: this.x(x1), y: this.y(y1) }, end: { x: this.x(x2), y: this.y(y2) }, thickness: staerke, color: SCHWARZ });
  }

  kreis(x: number, y: number, r: number, staerke: number): void {
    this.page.drawCircle({ x: this.x(x), y: this.y(y), size: r, borderColor: SCHWARZ, borderWidth: staerke });
  }
}

/** Gelbes Zeichen mit der Nummer im Kreis */
function zeichen(z: Zeichner, nr: string): void {
  const r = ZEICHEN.x + ZEICHEN.b;
  const u = ZEICHEN.y + ZEICHEN.h;
  z.flaeche(ZEICHEN.x, ZEICHEN.y, r, u, GELB);
  z.rahmen(ZEICHEN.x, ZEICHEN.y, r, u, 0.6);
  z.flaeche(ZEICHEN.x - 0.3, ZEICHEN.y - 0.3, r + 0.3, ZEICHEN.y + ZEICHEN.balken, SCHWARZ);
  z.flaeche(ZEICHEN.x - 0.3, u - ZEICHEN.balken, r + 0.3, u + 0.3, SCHWARZ);
  z.kreis(KREIS.x, KREIS.y, KREIS.r, 2.3);
  if (!nr) return;
  const g = z.passend(nr, KREIS.r * 1.55, 40, 8, true);
  z.textMitte(nr, KREIS.x, KREIS.y + g * 0.36, g, true);
}

/** Kasten „MEMO“ mit Betreff, Verfasser und Datum/Uhrzeit */
function kopf(z: Zeichner, m: Memo): void {
  z.rahmen(KOPF.x, KOPF.y, KOPF.r, KOPF.u, 1.8);
  z.text('MEMO', KOPF.x + 6, KOPF.y + KOPF.zeile - 8, 20, true);
  const zeilen: [string, string][] = [
    ['Betreff', m.betreff.trim()],
    ['Verfasser', m.verfasser.trim()],
    ['Datum/Uhrzeit', m.zeit ? taktisch(m.zeit) : ''],
  ];
  const x = KOPF.x + 6;
  const wert = x + z.breite('Datum/Uhrzeit', 7.5) + 8;
  zeilen.forEach(([name, text], i) => {
    const oben = KOPF.y + (i + 1) * KOPF.zeile;
    const grund = oben + KOPF.zeile - 10;
    z.linie(KOPF.x, oben, KOPF.r, oben, 0.6);
    z.text(name, x, grund, 7.5, false, DUNKELGRAU);
    if (!text) return;
    const platz = KOPF.r - 6 - wert;
    const g = z.passend(text, platz, 13, 8, true);
    z.text(z.gekuerzt(text, platz, g, true), wert, grund, g, true);
  });
}

/** Textfeld; bei festgeschriebenen Memos wird der freie Rest entwertet */
function textfeld(z: Zeichner, zeilen: string[], entwerten: boolean): void {
  const ab = FELD.y + 6 + zeilen.length * ZEILE + 3;
  if (entwerten && zeilen.length < ZEILEN_JE_BLATT) {
    z.flaeche(FELD.x, ab, FELD.r, FELD.u, ENTWERTET);
    const [l, r, o, u] = [FELD.x + 5, FELD.r - 5, ab + 4, FELD.u - 5];
    z.linie(l, o, r, o, 0.9);
    z.linie(r, o, l, u, 0.9);
    z.linie(l, u, r, u, 0.9);
    if (u - o > 2 * ZEILE) z.textMitte('– Ende des Memos, Rest entwertet –', (l + r) / 2, o + 12, 7, false, DUNKELGRAU);
  }
  z.rahmen(FELD.x, FELD.y, FELD.r, FELD.u, 1.8);
  zeilen.forEach((t, i) => z.text(t, FELD.x + RAND, FELD.y + 6 + (i + 1) * ZEILE - 4, SCHRIFT_INHALT));
}

export interface PdfErgebnis {
  bytes: Uint8Array;
  blaetter: number;
}

async function schriftenEinbetten(doc: PDFDocument): Promise<Schriften> {
  const [n, b] = await Promise.all([doc.embedFont(StandardFonts.Helvetica), doc.embedFont(StandardFonts.HelveticaBold)]);
  return { n, b, zeichen: new Set(n.getCharacterSet()) };
}

let messDoc: Promise<Schriften> | null = null;
const messSchriften = (): Promise<Schriften> => (messDoc ??= PDFDocument.create().then(schriftenEinbetten));

const zeilenMit = (s: Schriften, inhalt: string): string[] =>
  umbrechen(inhalt, INHALT_BREITE, (t, g) => s.n.widthOfTextAtSize(bereinigen(s, t), g), SCHRIFT_INHALT);

/** Textzeilen so, wie sie in der PDF stehen (auch für die Blattzahl in der App). */
export async function inhaltZeilen(inhalt: string): Promise<string[]> {
  return zeilenMit(await messSchriften(), inhalt);
}

export async function pdfErzeugen(m: Memo): Promise<PdfErgebnis> {
  const doc = await PDFDocument.create();
  const s = await schriftenEinbetten(doc);
  const blaetter = blaetterAufteilen(zeilenMit(s, m.inhalt));
  const fest = festgeschrieben(m);

  for (const [i, zeilen] of blaetter.entries()) {
    const z = new Zeichner(doc.addPage([SEITE.b, SEITE.h]), s);
    const letztes = i === blaetter.length - 1;
    z.rahmen(0, 0, RAHMEN.b, RAHMEN.h, 1.2);
    zeichen(z, m.nr.trim());
    kopf(z, m);
    textfeld(z, zeilen, fest && letztes);
    // Zeile unter dem Rahmen
    const unten = RAHMEN.h + 11;
    if (fest) z.text(`Prüfsumme ${m.h.slice(0, 16)}`, 0, unten, 6, false, DUNKELGRAU);
    else if (m.inhalt.trim() || m.betreff.trim()) z.text('ENTWURF – nicht fertiggestellt', 0, unten, 6, false, DUNKELGRAU);
    if (blaetter.length > 1) z.textRechts(`Blatt ${i + 1} von ${blaetter.length}${letztes ? '' : ' – Fortsetzung auf dem nächsten Blatt'}`, RAHMEN.b, unten, 7, true);
  }

  // feste Zeitangaben → gleiches Memo ergibt dieselbe Datei
  const zeit = new Date(m.zeit || m.erstellt);
  doc.setTitle(`Memo ${m.nr ? 'Nr. ' + m.nr : ''}`.trim());
  if (m.betreff) doc.setSubject(m.betreff);
  doc.setCreator('TZ-App Memo');
  doc.setProducer('TZ-App Memo (pdf-lib)');
  doc.setCreationDate(zeit);
  doc.setModificationDate(zeit);
  await datenEinbetten(doc, dateiInhalt([m], zeit), zeit, PDF_DATEN_MEMO);
  return { bytes: await doc.save(), blaetter: blaetter.length };
}

/** Dateiname, z. B. „Memo_Nr12_161534DEZ26.pdf“ */
export function dateiName(m: Memo, endung: string): string {
  const nr = m.nr.trim() ? `_Nr${m.nr.trim()}` : '';
  return `Memo${nr}_${taktisch(m.zeit || m.erstellt)}`.replace(/[^\p{L}\p{N}_.-]+/gu, '-') + endung;
}
