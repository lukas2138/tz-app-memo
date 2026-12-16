import { describe, expect, it } from 'vitest';
import { PDF_DATEN_MEMO, TeileSammler, dateiInhalt, dateiLesen, lesen, linkFuer, qrInhalte } from '../src/codec';
import { fertigstellen, naechsteNr, pruefen, stand, zusammenfuehren } from '../src/memo';
import { SEITE, ZEILEN_JE_BLATT, blaetterAufteilen, dateiName, inhaltZeilen, pdfErzeugen } from '../src/pdf';
import { datenAuslesen } from '../src/pdfdaten';
import { normalisieren, type Memo } from '../src/typen';
import { taktisch } from '../src/zeit';

function neu(teil: Partial<Memo> = {}): Memo {
  return {
    id: 'abc123',
    nr: '7',
    betreff: 'Sandsäcke',
    verfasser: 'Muster',
    zeit: '',
    inhalt: '500 Sandsäcke am Deichfuß eingelagert.\nAbholung über Tor 2.',
    h: '',
    erstellt: '2026-12-16T08:00:00.000Z',
    ...teil,
  };
}

describe('Ablauf', () => {
  it('Fertigstellen setzt Datum/Uhrzeit und schreibt fest', async () => {
    const m = neu();
    expect(stand(m)).toBe('entwurf');
    await fertigstellen(m, new Date('2026-12-16T08:36:00Z'));
    expect(m.zeit).toBe('2026-12-16T08:36:00.000Z');
    expect(m.h).toMatch(/^[0-9a-f]{64}$/);
    expect(stand(m)).toBe('fertig');
    expect((await pruefen(m)).ok).toBe(true);
    await expect(fertigstellen(m)).rejects.toThrow('bereits');
  });

  it('eingetragene Zeit bleibt', async () => {
    const m = neu({ zeit: '2026-12-15T10:00:00.000Z' });
    await fertigstellen(m);
    expect(m.zeit).toBe('2026-12-15T10:00:00.000Z');
  });

  it('erkennt Veränderungen an jedem Feld', async () => {
    const m = neu();
    await fertigstellen(m);
    for (const f of ['nr', 'betreff', 'verfasser', 'zeit', 'inhalt'] as const) {
      expect((await pruefen({ ...m, [f]: m[f] + 'x' })).ok, f).toBe(false);
    }
  });

  it('Pflichtfelder', async () => {
    await expect(fertigstellen(neu({ betreff: ' ', verfasser: '', inhalt: '' }))).rejects.toThrow('Betreff, Verfasser, Text');
  });

  it('Nummer zählt wie beim Schadenkonto hoch: höchste vorhandene + 1', () => {
    expect(naechsteNr([])).toBe('1');
    expect(naechsteNr([neu({ nr: '7' }), neu({ nr: 'M12' }), neu({ nr: '30', eingelesen: true }), neu({ nr: '' })])).toBe('31');
  });
});

describe('Zusammenführen', () => {
  it('übernimmt fertige Fassungen und trennt abweichende', async () => {
    const a = neu();
    await fertigstellen(a);
    expect(zusammenfuehren(null, a, () => 'neu').art).toBe('neu');
    expect(zusammenfuehren(neu(), a, () => 'neu')).toEqual({ art: 'ergaenzt', memo: a });
    expect(zusammenfuehren(a, neu({ inhalt: 'Entwurf' }), () => 'neu')).toEqual({ art: 'gleich', memo: a });
    expect(zusammenfuehren(a, { ...a }, () => 'neu').art).toBe('gleich');
    const c = neu({ inhalt: 'anders' });
    await fertigstellen(c);
    const x = zusammenfuehren(a, c, () => 'neu');
    expect(x.art).toBe('abweichend');
    expect(x.memo.id).toBe('neu');
  });
});

describe('Weitergabe', () => {
  it('Link und QR-Code enthalten das ganze Memo', async () => {
    const m = neu();
    await fertigstellen(m);
    const link = linkFuer(m);
    expect(link.startsWith('https://memo.tz-lehrte.de/#m=')).toBe(true);
    expect(qrInhalte(m)).toHaveLength(1);
    for (const t of [link, qrInhalte(m)[0] ?? '']) {
      const g = lesen(t);
      expect(g).toEqual({ art: 'memo', memo: m });
    }
  });

  it('langes Memo auf mehrere QR-Codes', async () => {
    let x = 12345;
    const zufall = Array.from({ length: 3000 }, () => {
      x = (x * 1103515245 + 12345) % 2147483648;
      return String.fromCharCode(65 + (x % 26));
    }).join('');
    const m = neu({ inhalt: zufall });
    await fertigstellen(m);
    const qr = qrInhalte(m);
    expect(qr.length).toBeGreaterThan(1);
    const s = new TeileSammler();
    let fertig: Memo | undefined;
    for (const c of [...qr].reverse()) {
      const g = lesen(c);
      if (g.art === 'teil') fertig = s.hinzu(g.teil).memo ?? fertig;
    }
    expect(fertig).toEqual(m);
  });

  it('Datei', () => {
    const liste = dateiLesen(dateiInhalt([neu({ eingelesen: true })]));
    expect(liste[0]).toEqual(neu());
    expect(() => dateiLesen('{}')).toThrow('Keine Memodatei');
  });
});

describe('PDF', () => {
  it('ist A5 quer, enthält das Memo als Daten und ist reproduzierbar', async () => {
    const m = neu();
    await fertigstellen(m, new Date('2026-12-16T08:36:00Z'));
    const a = await pdfErzeugen(m);
    expect(a.blaetter).toBe(1);
    expect([SEITE.b, SEITE.h]).toEqual([595.28, 419.53]);
    expect(dateiLesen((await datenAuslesen(a.bytes, PDF_DATEN_MEMO)) ?? '')[0]).toEqual(m);
    const b = await pdfErzeugen(m);
    expect(Buffer.from(b.bytes).equals(Buffer.from(a.bytes))).toBe(true);
  });

  it('leerer Vordruck, Folgeblätter und nicht darstellbare Zeichen', async () => {
    expect((await pdfErzeugen(neu({ nr: '', betreff: '', verfasser: '', inhalt: '' }))).blaetter).toBe(1);
    const lang = neu({ inhalt: Array.from({ length: ZEILEN_JE_BLATT + 1 }, (_, i) => `Zeile ${i + 1} 🚒`).join('\n'), betreff: 'B'.repeat(300) });
    await fertigstellen(lang);
    expect((await pdfErzeugen(lang)).blaetter).toBe(2);
    expect(blaetterAufteilen(await inhaltZeilen(lang.inhalt)).map((b) => b.length)).toEqual([ZEILEN_JE_BLATT, 1]);
  });

  it('fremde Datei', async () => {
    expect(await datenAuslesen(new Uint8Array([1, 2, 3]), PDF_DATEN_MEMO)).toBeNull();
  });

  it('Dateiname', () => {
    expect(dateiName(neu({ nr: '7/1', zeit: '2026-12-16T08:36:00Z' }), '.pdf')).toMatch(/^Memo_Nr7-1_16\d{4}DEZ26\.pdf$/);
  });
});

describe('Hilfen', () => {
  it('Zeitformat', () => {
    expect(taktisch(new Date(2026, 11, 16, 9, 5))).toBe('160905DEZ26');
  });
  it('normalisieren', () => {
    expect(normalisieren({})).toBeNull();
    expect(normalisieren({ id: 'x', zeit: 'quatsch' })?.zeit).toBe('');
  });
});
