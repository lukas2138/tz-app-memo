// Weitergabe eines Memos über Link, QR-Code und Datei.
//   #m=…           komplettes Memo
//   #q=ID.i.n.…    Teil i von n – falls ein Memo nicht in einen QR-Code passt
// Der Teil hinter „#“ wird vom Browser nicht an den Server geschickt – die Daten bleiben beim Nutzer.

import { deflateSync, inflateSync, strFromU8, strToU8 } from 'fflate';
import { normalisieren, type Memo } from './typen';

const VERSION = 1;

export function b64url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function vonB64url(str: string): Uint8Array {
  const s = str.replace(/-/g, '+').replace(/_/g, '/');
  const bin = atob(s + '==='.slice((s.length + 3) % 4));
  const b = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) b[i] = bin.charCodeAt(i);
  return b;
}

/** Kurzform: Feldnamen gekürzt, leere Felder weggelassen. */
function kompakt(m: Memo): unknown {
  const o: Record<string, unknown> = { v: VERSION, id: m.id, c: m.erstellt };
  const felder: [string, string][] = [
    ['n', m.nr],
    ['b', m.betreff],
    ['vf', m.verfasser],
    ['z', m.zeit],
    ['t', m.inhalt],
    ['h', m.h],
  ];
  for (const [k, w] of felder) if (w) o[k] = w;
  return o;
}

function langform(o: unknown): Memo {
  if (!o || typeof o !== 'object' || (o as { v?: unknown }).v !== VERSION) throw new Error('Unbekanntes Datenformat');
  const r = o as Record<string, unknown>;
  const m = normalisieren({ id: r.id, nr: r.n, betreff: r.b, verfasser: r.vf, zeit: r.z, inhalt: r.t, h: r.h, erstellt: r.c });
  if (!m) throw new Error('Ungültige Daten');
  return m;
}

function packen(o: unknown): string {
  return b64url(deflateSync(strToU8(JSON.stringify(o)), { level: 9 }));
}

function entpacken(str: string): unknown {
  return JSON.parse(strFromU8(inflateSync(vonB64url(str)))) as unknown;
}

/**
 * Feste Adresse der App in Link und QR-Code – unabhängig davon, unter welcher Adresse die App gerade läuft.
 * Eingelesen werden Codes mit jeder Adresse, maßgeblich ist nur der Teil hinter „#“.
 */
export const APP_ADRESSE = 'https://memo.tz-lehrte.de/';
export const basis = (): string => APP_ADRESSE;

/** Link mit dem kompletten Memo. */
export function linkFuer(m: Memo): string {
  return basis() + '#m=' + packen(kompakt(m));
}

/** Höchstlänge eines Links pro QR-Code – darüber wird der Code zu dicht, um ihn vom Bildschirm sicher zu lesen. */
export const QR_MAX_LAENGE = 1300;

/** QR-Code-Inhalte. Passt alles in einen Code, ist es ein #m=-Link, sonst mehrere #q=-Teile. */
export function qrInhalte(m: Memo): string[] {
  const daten = packen(kompakt(m));
  const einzeln = basis() + '#m=' + daten;
  if (einzeln.length <= QR_MAX_LAENGE) return [einzeln];
  const kennung = Math.random().toString(36).slice(2, 8);
  const kopf = basis().length + 4 + kennung.length + 10;
  const stueck = Math.max(200, QR_MAX_LAENGE - kopf);
  const n = Math.ceil(daten.length / stueck);
  return Array.from({ length: n }, (_, i) => `${basis()}#q=${kennung}.${i + 1}.${n}.${daten.slice(i * stueck, (i + 1) * stueck)}`);
}

export interface Teil {
  kennung: string;
  i: number;
  n: number;
  daten: string;
}

export type Gelesen = { art: 'memo'; memo: Memo } | { art: 'teil'; teil: Teil };

/** Liest einen Link bzw. QR-Code-Inhalt. */
export function lesen(text: string): Gelesen {
  const t = text.trim();
  const m = t.match(/#m=([A-Za-z0-9_-]+)/);
  if (m?.[1]) return { art: 'memo', memo: langform(entpacken(m[1])) };
  const q = t.match(/#q=([a-z0-9]+)\.(\d+)\.(\d+)\.([A-Za-z0-9_-]+)/);
  if (q?.[1] && q[4]) return { art: 'teil', teil: { kennung: q[1], i: Number(q[2]), n: Number(q[3]), daten: q[4] } };
  throw new Error('Kein Memo-Code');
}

/** Sammelt die Teile mehrteiliger QR-Codes; liefert das Memo, sobald alle Teile da sind. */
export class TeileSammler {
  private readonly teile = new Map<string, Map<number, Teil>>();

  hinzu(t: Teil): { memo?: Memo; vorhanden: number; n: number } {
    const m = this.teile.get(t.kennung) ?? new Map<number, Teil>();
    this.teile.set(t.kennung, m);
    m.set(t.i, t);
    if (m.size < t.n) return { vorhanden: m.size, n: t.n };
    const daten = Array.from({ length: t.n }, (_, i) => m.get(i + 1)?.daten ?? '').join('');
    this.teile.delete(t.kennung);
    return { memo: langform(entpacken(daten)), vorhanden: t.n, n: t.n };
  }
}

// ---------- Memodatei (JSON) – Sicherung und in der PDF eingebettete Daten ----------

export const DATEI_FORMAT = 'tz-memo';
/** Name der in der PDF eingebetteten Datei */
export const PDF_DATEN_MEMO = 'tz-memo.json';

export interface Datei {
  format: typeof DATEI_FORMAT;
  version: 1;
  exportiert: string;
  memos: Memo[];
}

export function dateiInhalt(memos: Memo[], zeitpunkt = new Date()): string {
  const datei: Datei = {
    format: DATEI_FORMAT,
    version: 1,
    exportiert: zeitpunkt.toISOString(),
    // „eingelesen“ ist nur ein lokaler Vermerk
    memos: memos.map(({ eingelesen: _e, ...m }) => m),
  };
  return JSON.stringify(datei);
}

export function dateiLesen(text: string): Memo[] {
  let o: unknown;
  try {
    o = JSON.parse(text);
  } catch {
    throw new Error('Keine Memodatei.');
  }
  if (!o || typeof o !== 'object' || (o as { format?: unknown }).format !== DATEI_FORMAT) throw new Error('Keine Memodatei.');
  const r = o as Partial<Datei>;
  const liste = (Array.isArray(r.memos) ? r.memos : []).map(normalisieren).filter((e): e is Memo => !!e);
  if (!liste.length) throw new Error('Die Datei enthält kein Memo.');
  return liste;
}
