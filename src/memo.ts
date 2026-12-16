// Fachlogik des Memos – ohne Oberfläche und Speicher, damit sie testbar bleibt.
//
// Ablauf: Entwurf schreiben → „Fertigstellen“: Datum/Uhrzeit wird gesetzt (falls leer) und das Memo festgeschrieben
// (Prüfsumme). Weitergabe als PDF, Link oder QR-Code oder an die Lagekarte. Festgeschriebenes kann nicht mehr geändert werden.

import type { Memo } from './typen';

const hex = (buf: ArrayBuffer): string => Array.from(new Uint8Array(buf), (b) => b.toString(16).padStart(2, '0')).join('');

export async function sha256(text: string): Promise<string> {
  if (!globalThis.crypto?.subtle) throw new Error('Diese Umgebung bietet keine Prüfsummen (nur über https nutzbar).');
  return hex(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text)));
}

export const festgeschrieben = (m: Memo): boolean => !!m.h;

/** Prüfsumme über alle Felder der Vorlage */
export const pruefsumme = (m: Memo): Promise<string> =>
  sha256(JSON.stringify(['tz-memo-1', m.id, m.nr, m.betreff, m.verfasser, m.zeit, m.inhalt]));

export interface Pruefergebnis {
  ok: boolean;
  grund?: string;
}

export async function pruefen(m: Memo): Promise<Pruefergebnis> {
  if (m.h && (await pruefsumme(m)) !== m.h) return { ok: false, grund: 'Inhalt verändert' };
  return { ok: true };
}

/** Pflichtfelder vor dem Festschreiben */
export function fehlendeAngaben(m: Memo): string[] {
  const f: string[] = [];
  if (!m.betreff.trim()) f.push('Betreff');
  if (!m.verfasser.trim()) f.push('Verfasser');
  if (!m.inhalt.trim()) f.push('Text');
  return f;
}

/** Memo festschreiben. Datum/Uhrzeit wird auf jetzt gesetzt, wenn nichts eingetragen ist. */
export async function fertigstellen(m: Memo, jetzt = new Date()): Promise<void> {
  if (festgeschrieben(m)) throw new Error('Das Memo ist bereits festgeschrieben.');
  const fehlt = fehlendeAngaben(m);
  if (fehlt.length) throw new Error(`Bitte ausfüllen: ${fehlt.join(', ')}.`);
  m.nr = m.nr.trim();
  m.betreff = m.betreff.trim();
  m.verfasser = m.verfasser.trim();
  m.inhalt = m.inhalt.replace(/\s+$/, '');
  if (!m.zeit) m.zeit = jetzt.toISOString();
  m.h = await pruefsumme(m);
}

export type Stand = 'entwurf' | 'fertig';
export const stand = (m: Memo): Stand => (festgeschrieben(m) ? 'fertig' : 'entwurf');
export const STAND_TEXT: Record<Stand, string> = { entwurf: 'Entwurf', fertig: 'Fertig' };

/** Nächste Nummer wie beim Schadenkonto: höchste Nummer aller Memos auf diesem Gerät + 1. */
export function naechsteNr(alle: Memo[]): string {
  const zahlen = alle.map((m) => parseInt(m.nr.replace(/\D+/g, ''), 10)).filter((n) => Number.isFinite(n));
  return String((zahlen.length ? Math.max(...zahlen) : 0) + 1);
}

export type Ergebnis = { art: 'neu' | 'ergaenzt' | 'gleich' | 'abweichend'; memo: Memo };

/**
 * Führt ein eingelesenes Memo mit der gespeicherten Fassung zusammen.
 *  - nicht vorhanden → neu
 *  - hier Entwurf, eingelesen festgeschrieben (oder neuerer Entwurf) → eingelesene Fassung übernehmen
 *  - beide festgeschrieben, aber verschieden → eingelesene als eigenes Memo (neue Kennung)
 */
export function zusammenfuehren(hier: Memo | null, ein: Memo, neueId: () => string): Ergebnis {
  if (!hier) return { art: 'neu', memo: ein };
  if (hier.h && ein.h) return hier.h === ein.h ? { art: 'gleich', memo: hier } : { art: 'abweichend', memo: { ...ein, id: neueId() } };
  if (hier.h) return { art: 'gleich', memo: hier };
  if (ein.h || (ein.geaendert ?? ein.erstellt) > (hier.geaendert ?? hier.erstellt)) return { art: 'ergaenzt', memo: ein };
  return { art: 'gleich', memo: hier };
}

/** Kurzbezeichnung, z. B. „Nr. 12 · Sandsäcke“ */
export function bezeichnung(m: Memo): string {
  return `${m.nr.trim() ? `Nr. ${m.nr.trim()}` : 'ohne Nr.'} · ${m.betreff.trim() || '…'}`;
}
