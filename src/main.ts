import './style.css';
import { PDF_DATEN_MEMO, TeileSammler, dateiInhalt, dateiLesen, linkFuer, lesen, qrInhalte, type Teil } from './codec';
import { lagekarteGeraet } from './geraete';
import { LAGEKARTE_ADRESSE, LAGEKARTE_FENSTER, LAGEKARTE_VORHANDEN, LagekarteBruecke, NOCH_NICHT, anLagekarteUebergeben } from './lagekarte';
import { empfangen, scannerAdresse, scannerKennungAusAdresse, verbinden, type Empfaenger, type Sender } from './fernscanner';
import { STAND_TEXT, bezeichnung, fehlendeAngaben, fertigstellen, festgeschrieben, naechsteNr, pruefen, stand, zusammenfuehren } from './memo';
import { ZEILEN_JE_BLATT, blaetterAufteilen, dateiName, inhaltZeilen, pdfErzeugen } from './pdf';
import { datenAuslesen } from './pdfdaten';
import { herunterladen, qrPdf, qrPngSpeichern, qrSvg } from './qr';
import { KameraLeser, codeAusDatei, kameraVerfuegbar } from './qrleser';
import * as speicher from './speicher';
import './thema';
import type { Memo } from './typen';
import { datumTaktisch, klartext, taktisch } from './zeit';

// ---------- Hilfen ----------

function $<T extends HTMLElement = HTMLElement>(id: string): T {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Element #${id} fehlt`);
  return el as T;
}

const esc = (s: string): string =>
  s.replace(/[&<>"']/g, (z) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[z] ?? z);

let toastZeit = 0;
function melden(text: string, dauer = 3500): void {
  const m = $('toast');
  m.textContent = text;
  m.classList.add('sichtbar');
  clearTimeout(toastZeit);
  toastZeit = window.setTimeout(() => m.classList.remove('sichtbar'), dauer);
}

function fehler(e: unknown): void {
  melden(e instanceof Error ? e.message : String(e), 6000);
}

/** Führt eine Aktion aus, sperrt dabei den Knopf und meldet Fehler. */
async function mitKnopf(knopf: HTMLButtonElement, f: () => Promise<void>): Promise<void> {
  if (knopf.disabled) return;
  knopf.disabled = true;
  try {
    await f();
  } catch (e) {
    fehler(e);
  } finally {
    knopf.disabled = false;
  }
}

/** TThhmmMMMJJ mit fetter Uhrzeit */
function zeitHtml(iso: string): string {
  const t = taktisch(iso);
  return `${t.slice(0, 2)}<b>${t.slice(2, 6)}</b>${t.slice(6)}`;
}

/** ISO → Wert für <input type="datetime-local"> (Ortszeit) */
function alsLokal(iso: string): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const z = (n: number): string => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${z(d.getMonth() + 1)}-${z(d.getDate())}T${z(d.getHours())}:${z(d.getMinutes())}`;
}

function vonLokal(wert: string): string {
  if (!wert) return '';
  const d = new Date(wert);
  return Number.isNaN(d.getTime()) ? '' : d.toISOString();
}

const AKTIV_SCHLUESSEL = 'tz-memo-aktiv';
const LETZTE_PERSON = 'tz-memo-verfasser';

// ---------- Zustand ----------

let aktiv: Memo;
let renderLauf = 0;

const feld = {
  nr: $<HTMLInputElement>('f-nr'),
  betreff: $<HTMLInputElement>('f-betreff'),
  verfasser: $<HTMLInputElement>('f-verfasser'),
  zeit: $<HTMLInputElement>('f-zeit'),
  inhalt: $<HTMLTextAreaElement>('f-inhalt'),
};

// ---------- Liste ----------

function listeRendern(): void {
  const ul = $('memos');
  const liste = speicher.alle().sort((a, b) => (b.geaendert ?? b.erstellt).localeCompare(a.geaendert ?? a.erstellt));
  ul.innerHTML = '';
  if (!liste.length) ul.innerHTML = '<li class="leer">Noch keine Memos.</li>';
  for (const m of liste) {
    const li = document.createElement('li');
    const st = stand(m);
    li.innerHTML = `<button class="eintrag-liste${m.id === aktiv.id ? ' aktiv' : ''}">
        <span class="memo-zeichen klein${st === 'entwurf' ? ' entwurf' : ''}"><span>${esc(m.nr.trim() || '–')}</span></span>
        <span class="liste-text"><strong>${esc(m.betreff.trim() || 'Ohne Betreff')}</strong>
        <small>${STAND_TEXT[st]}${m.zeit ? ' · ' + taktisch(m.zeit) : ''}</small></span>
      </button>`;
    li.querySelector('button')?.addEventListener('click', () => {
      laden(m.id);
      document.body.classList.remove('liste-offen');
    });
    ul.appendChild(li);
  }
}

// ---------- Laden / Anzeigen ----------

function laden(id: string): void {
  const m = speicher.hole(id);
  if (!m) return;
  aktiv = m;
  localStorage.setItem(AKTIV_SCHLUESSEL, id);
  render();
}

function render(): void {
  const m = aktiv;
  const fest = festgeschrieben(m);
  const st = stand(m);

  const werte: [HTMLInputElement | HTMLTextAreaElement, string][] = [
    [feld.nr, m.nr],
    [feld.betreff, m.betreff],
    [feld.verfasser, m.verfasser],
    [feld.inhalt, m.inhalt],
  ];
  for (const [f, w] of werte) {
    if (document.activeElement !== f || fest) f.value = w;
    f.readOnly = fest;
  }
  if (document.activeElement !== feld.zeit) feld.zeit.value = alsLokal(m.zeit);
  feld.zeit.hidden = fest;
  $('o-zeit').hidden = !fest;
  $('o-zeit').innerHTML = m.zeit ? zeitHtml(m.zeit) : '–';
  $('o-zeit').title = m.zeit ? klartext(m.zeit) : '';
  $('zeit-hinweis').hidden = fest;

  const stEl = $('stand');
  stEl.textContent = STAND_TEXT[st];
  stEl.className = 'marke' + (st === 'entwurf' ? ' grau' : ' ende');
  $('herkunft').hidden = !m.eingelesen;
  $('aktionen-entwurf').hidden = fest;

  const teilen = $<HTMLButtonElement>('btn-teilen');
  teilen.disabled = !fest;
  teilen.title = fest ? '' : 'Erst nach dem Fertigstellen möglich';
  karteKnopfZeigen();
  void pruefungAnzeigen(++renderLauf);
  void blaetterAnzeigen(renderLauf);
  teilenVorbereiten();
  listeRendern();
}

async function pruefungAnzeigen(lauf: number): Promise<void> {
  const el = $('pruef');
  if (!festgeschrieben(aktiv)) {
    el.hidden = true;
    return;
  }
  try {
    const r = await pruefen(aktiv);
    if (lauf !== renderLauf) return;
    el.hidden = false;
    el.textContent = r.ok ? '✓ Prüfsumme in Ordnung' : `⚠ ${r.grund}`;
    el.className = r.ok ? 'marke' : 'marke warn';
    el.title = `Prüfsumme ${aktiv.h}`;
  } catch (e) {
    el.hidden = false;
    el.textContent = '⚠ ' + (e instanceof Error ? e.message : String(e));
    el.className = 'marke warn';
  }
}

async function blaetterAnzeigen(lauf: number): Promise<void> {
  const zeilen = await inhaltZeilen(aktiv.inhalt);
  if (lauf !== renderLauf) return;
  const n = blaetterAufteilen(zeilen).length;
  $('blaetter').textContent =
    n > 1 ? `${zeilen.length} Zeilen – in der PDF ${n} Blätter (je ${ZEILEN_JE_BLATT} Zeilen).` : `${zeilen.length} von ${ZEILEN_JE_BLATT} Zeilen eines Blattes.`;
}

// ---------- Bearbeiten (nur Entwurf) ----------

function entwurfAendern(f: (m: Memo) => void): void {
  if (festgeschrieben(aktiv)) return;
  f(aktiv);
  speicher.speichere(aktiv);
  listeRendern();
  void blaetterAnzeigen(++renderLauf);
  teilenVorbereiten();
}

feld.nr.addEventListener('input', () => entwurfAendern((m) => (m.nr = feld.nr.value)));
feld.betreff.addEventListener('input', () => entwurfAendern((m) => (m.betreff = feld.betreff.value)));
feld.verfasser.addEventListener('input', () => entwurfAendern((m) => (m.verfasser = feld.verfasser.value)));
feld.zeit.addEventListener('change', () => entwurfAendern((m) => (m.zeit = vonLokal(feld.zeit.value))));
feld.inhalt.addEventListener('input', () => entwurfAendern((m) => (m.inhalt = feld.inhalt.value)));

// ---------- Fertigstellen ----------

function fertigOeffnen(): void {
  const fehlt = fehlendeAngaben(aktiv);
  if (fehlt.length) throw new Error(`Bitte ausfüllen: ${fehlt.join(', ')}.`);
  $('fertig-name').textContent = bezeichnung(aktiv);
  $('fertig-zeit').textContent = aktiv.zeit ? `Datum/Uhrzeit: ${taktisch(aktiv.zeit)}.` : 'Datum und Uhrzeit werden auf jetzt gesetzt.';
  $<HTMLDialogElement>('dlg-fertig').showModal();
}

async function fertigAusfuehren(): Promise<void> {
  const kopie: Memo = structuredClone(aktiv);
  await fertigstellen(kopie);
  aktiv = kopie;
  speicher.speichere(aktiv);
  // nur selbst geschriebene Memos bestimmen den Vorschlag für das nächste
  if (!aktiv.eingelesen) localStorage.setItem(LETZTE_PERSON, aktiv.verfasser);
  $<HTMLDialogElement>('dlg-fertig').close();
  render();
  melden(`Memo fertiggestellt (${taktisch(aktiv.zeit)}) – jetzt weitergeben: PDF oder Link & QR-Code.`, 6000);
}

// ---------- PDF ----------

async function pdfBlob(m = aktiv): Promise<Blob> {
  const r = await pdfErzeugen(m);
  return new Blob([r.bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' });
}

// Teilen über das Teilen-Menü des Geräts (Web Share API): navigator.share() muss unmittelbar aus dem Klick
// heraus aufgerufen werden – deshalb wird die PDF vorab im Hintergrund erzeugt.
const teilenMoeglich = typeof navigator.share === 'function' && typeof navigator.canShare === 'function';
const pdfTeilbar = ((): boolean => {
  if (!teilenMoeglich) return false;
  try {
    return navigator.canShare({ files: [new File(['%PDF'], 'test.pdf', { type: 'application/pdf' })] });
  } catch {
    return false;
  }
})();

const standSchluessel = (m: Memo): string => `${m.id}:${m.geaendert ?? ''}:${m.h}`;
let fertigePdf: { schluessel: string; blob: Blob } | null = null;
let teilenZeit = 0;

function teilenVorbereiten(): void {
  if (!pdfTeilbar) return;
  clearTimeout(teilenZeit);
  teilenZeit = window.setTimeout(() => {
    const m = aktiv;
    const schluessel = standSchluessel(m);
    if (fertigePdf?.schluessel === schluessel) return;
    pdfBlob(m)
      .then((blob) => {
        if (standSchluessel(aktiv) === schluessel) fertigePdf = { schluessel, blob };
      })
      .catch(() => undefined);
  }, 400);
}

function pdfTeilen(): Promise<void> {
  const bereit = fertigePdf?.schluessel === standSchluessel(aktiv) ? fertigePdf.blob : null;
  if (bereit) {
    const datei = new File([bereit], dateiName(aktiv, '.pdf'), { type: 'application/pdf' });
    // ohne vorheriges await – sonst verfällt die Nutzeraktion
    return navigator.share({ files: [datei], title: `Memo ${aktiv.nr ? 'Nr. ' + aktiv.nr : ''}`.trim() }).catch((e: unknown) => {
      const name = (e as Error).name;
      if (name === 'AbortError') return;
      herunterladen(bereit, dateiName(aktiv, '.pdf'));
      melden('Teilen wurde vom Browser abgelehnt – PDF gespeichert.', 6000);
    });
  }
  return pdfBlob().then((blob) => {
    herunterladen(blob, dateiName(aktiv, '.pdf'));
    melden('Die PDF war noch nicht fertig vorbereitet – sie wurde gespeichert.', 6000);
  });
}

// ---------- Link & QR ----------

const ERST_FERTIG = 'Bitte das Memo zuerst fertigstellen.';
let qrCodes: string[] = [];
let qrIndex = 0;

function qrZeigen(): void {
  $('qr').innerHTML = qrSvg(qrCodes[qrIndex] ?? '');
  $('qr-blaettern').hidden = qrCodes.length < 2;
  $('qr-stand').textContent = `Code ${qrIndex + 1} von ${qrCodes.length}`;
}

function teilenOeffnen(): void {
  if (!festgeschrieben(aktiv)) throw new Error(ERST_FERTIG);
  qrCodes = qrInhalte(aktiv);
  qrIndex = 0;
  $<HTMLTextAreaElement>('link').value = linkFuer(aktiv);
  $('teilen-umfang').textContent =
    qrCodes.length > 1 ? `QR-Code: verteilt auf ${qrCodes.length} Codes – alle nacheinander einlesen.` : 'QR-Code: das ganze Memo in einem Code.';
  qrZeigen();
  $<HTMLDialogElement>('dlg-teilen').showModal();
}

// ---------- Einlesen (Link, QR-Code, Datei) ----------

function uebernehmen(ein: Memo): string {
  const hier = speicher.hole(ein.id);
  const r = zusammenfuehren(hier, ein, speicher.neueId);
  const m = r.memo;
  if (r.art !== 'gleich' && r.art !== 'ergaenzt') m.eingelesen = true;
  else if (hier?.eingelesen) m.eingelesen = true;
  speicher.speichere(m);
  // Ein noch leerer Entwurf mit derselben Nummer rückt weiter, damit sie nicht doppelt vorkommt
  for (const e of speicher.alle()) {
    if (e.id === m.id || !istLeer(e) || e.nr.trim() !== m.nr.trim() || !e.nr.trim()) continue;
    e.nr = naechsteNr(speicher.alle());
    speicher.speichere(e);
  }
  laden(m.id);
  const name = bezeichnung(m);
  switch (r.art) {
    case 'neu':
      return `Memo ${name} eingelesen.`;
    case 'ergaenzt':
      return `Memo ${name} aktualisiert.`;
    case 'gleich':
      return `Memo ${name} ist auf diesem Gerät bereits aktuell.`;
    case 'abweichend':
      return `Memo ${name} weicht von der Fassung auf diesem Gerät ab – als eigenes Memo abgelegt.`;
  }
}

async function dateiEinlesen(datei: File): Promise<void> {
  const bytes = new Uint8Array(await datei.arrayBuffer());
  const istPdf = datei.type === 'application/pdf' || /\.pdf$/i.test(datei.name) || new TextDecoder().decode(bytes.subarray(0, 5)) === '%PDF-';
  let text: string | null;
  if (istPdf) {
    text = await datenAuslesen(bytes, PDF_DATEN_MEMO);
    if (!text) throw new Error('Diese PDF enthält keine Memodaten (nur PDFs aus der App „Memo“ lassen sich einlesen).');
  } else text = new TextDecoder().decode(bytes);
  const liste = dateiLesen(text);
  const texte = liste.map(uebernehmen);
  melden(liste.length > 1 ? `${liste.length} Memos eingelesen.` : (texte[0] ?? ''), 7000);
}

// ---------- QR-Code einlesen ----------

const sammler = new TeileSammler();
const gefunden = new Map<string, Memo>();
const teilStand = new Map<string, string>();
const leser = new KameraLeser($<HTMLVideoElement>('qrl-video'), (t) => codeVerarbeiten(t));
let letzterCode = '';

function qrlStatus(text: string, istFehler = false): void {
  const s = $('qrl-status');
  s.textContent = text;
  s.classList.toggle('fehler', istFehler);
}

function qrlListe(): void {
  const ul = $('qrl-liste');
  ul.innerHTML = '';
  for (const [, t] of teilStand) ul.insertAdjacentHTML('beforeend', `<li>▦ <span>${esc(t)}</span></li>`);
  for (const m of gefunden.values()) ul.insertAdjacentHTML('beforeend', `<li>✓ <span>${esc(bezeichnung(m))}</span></li>`);
  $<HTMLButtonElement>('qrl-uebernehmen').disabled = !gefunden.size;
}

function teilAufnehmen(t: Teil): void {
  const r = sammler.hinzu(t);
  if (r.memo) {
    teilStand.delete(t.kennung);
    gefunden.set(r.memo.id, r.memo);
    qrlStatus(`Alle ${r.n} Codes gelesen: ${bezeichnung(r.memo)}.`);
    if (leser.aktiv) leserStoppen();
  } else {
    teilStand.set(t.kennung, `Mehrteiliger Code: ${r.vorhanden} von ${r.n} gelesen`);
    qrlStatus(`Code ${t.i} von ${t.n} gelesen – weiter mit dem nächsten.`);
  }
  qrlListe();
}

function codeVerarbeiten(text: string): void {
  if (text === letzterCode) return;
  letzterCode = text;
  try {
    const g = lesen(text);
    if (g.art === 'memo') {
      gefunden.set(g.memo.id, g.memo);
      qrlStatus(`Gelesen: ${bezeichnung(g.memo)}.`);
      if (leser.aktiv) leserStoppen();
      qrlListe();
    } else teilAufnehmen(g.teil);
  } catch {
    qrlStatus('Kein Memo-Code.', true);
  }
}

function leserStoppen(): void {
  leser.stoppen();
  $('qrl-kamera').hidden = true;
  $('qrl-kamera-btn').textContent = '📷 Kamera starten';
}

function qrLesenOeffnen(): void {
  gefunden.clear();
  teilStand.clear();
  letzterCode = '';
  qrlStatus('');
  qrlListe();
  $('qrl-kamera-btn').hidden = !kameraVerfuegbar();
  $<HTMLDialogElement>('dlg-qr-lesen').showModal();
}

// ---------- Neues Memo ----------

function istLeer(m: Memo): boolean {
  return !festgeschrieben(m) && !m.betreff.trim() && !m.inhalt.trim();
}

function neuesMemo(): void {
  if (istLeer(aktiv)) {
    feld.betreff.focus();
    return;
  }
  const m = speicher.leer(naechsteNr(speicher.alle()));
  m.verfasser = localStorage.getItem(LETZTE_PERSON) ?? '';
  speicher.speichere(m);
  laden(m.id);
  feld.betreff.focus();
}

// ---------- Ereignisse ----------

$('btn-liste').addEventListener('click', () => document.body.classList.toggle('liste-offen'));
$('btn-neu').addEventListener('click', neuesMemo);

$('btn-fertig').addEventListener('click', () => {
  try {
    fertigOeffnen();
  } catch (e) {
    fehler(e);
  }
});
$('fertig-abbrechen').addEventListener('click', () => $<HTMLDialogElement>('dlg-fertig').close());
const btnFertigOk = $<HTMLButtonElement>('fertig-ok');
btnFertigOk.addEventListener('click', () => void mitKnopf(btnFertigOk, fertigAusfuehren));

const btnPdf = $<HTMLButtonElement>('btn-pdf');
btnPdf.addEventListener('click', () => void mitKnopf(btnPdf, async () => herunterladen(await pdfBlob(), dateiName(aktiv, '.pdf'))));
const btnDrucken = $<HTMLButtonElement>('btn-drucken');
btnDrucken.addEventListener('click', () => {
  // Fenster sofort öffnen (sonst blockiert der Browser das Pop-up), PDF danach hineinladen
  const w = window.open('', '_blank');
  void mitKnopf(btnDrucken, async () => {
    try {
      const blob = await pdfBlob();
      const url = URL.createObjectURL(blob);
      if (w) w.location.href = url;
      else herunterladen(blob, dateiName(aktiv, '.pdf'));
      setTimeout(() => URL.revokeObjectURL(url), 120_000);
    } catch (e) {
      w?.close();
      throw e;
    }
  });
});
const btnPdfTeilen = $<HTMLButtonElement>('btn-pdf-teilen');
btnPdfTeilen.hidden = !pdfTeilbar;
btnPdfTeilen.addEventListener('click', () => void mitKnopf(btnPdfTeilen, pdfTeilen));

$('btn-teilen').addEventListener('click', () => {
  try {
    teilenOeffnen();
  } catch (e) {
    fehler(e);
  }
});
$('qr-zurueck').addEventListener('click', () => {
  qrIndex = (qrIndex - 1 + qrCodes.length) % qrCodes.length;
  qrZeigen();
});
$('qr-weiter').addEventListener('click', () => {
  qrIndex = (qrIndex + 1) % qrCodes.length;
  qrZeigen();
});
$('btn-link-kopieren').addEventListener('click', () => {
  const t = $<HTMLTextAreaElement>('link').value;
  navigator.clipboard.writeText(t).then(
    () => melden('Link kopiert.'),
    () => {
      $<HTMLTextAreaElement>('link').select();
      melden('Bitte den markierten Link kopieren.');
    }
  );
});
const btnLinkTeilen = $<HTMLButtonElement>('btn-link-teilen');
btnLinkTeilen.hidden = !('share' in navigator);
btnLinkTeilen.addEventListener('click', () => {
  navigator.share({ title: `Memo ${bezeichnung(aktiv)}`, url: $<HTMLTextAreaElement>('link').value }).catch(() => undefined);
});
const btnQrPng = $<HTMLButtonElement>('btn-qr-png');
btnQrPng.addEventListener('click', () =>
  void mitKnopf(btnQrPng, () =>
    qrPngSpeichern(qrCodes[qrIndex] ?? '', dateiName(aktiv, qrCodes.length > 1 ? `_QR_${qrIndex + 1}von${qrCodes.length}.png` : '_QR.png'))
  )
);
const btnQrPdf = $<HTMLButtonElement>('btn-qr-pdf');
btnQrPdf.addEventListener('click', () =>
  void mitKnopf(btnQrPdf, async () => {
    const bytes = await qrPdf(qrCodes, `Memo ${bezeichnung(aktiv)}`);
    herunterladen(new Blob([bytes as Uint8Array<ArrayBuffer>], { type: 'application/pdf' }), dateiName(aktiv, '_QR-Codes.pdf'));
  })
);

// ---------- Übergabe an die Lagekarte ----------

const btnKarte = $<HTMLButtonElement>('btn-lagekarte');
const bruecke = new LagekarteBruecke(() => karteKnopfZeigen());

function karteKnopfZeigen(): void {
  const tab = bruecke.tabs[0];
  btnKarte.classList.toggle('wartet', !LAGEKARTE_VORHANDEN);
  $('btn-verbinden').classList.toggle('wartet', !LAGEKARTE_VORHANDEN);
  btnKarte.disabled = LAGEKARTE_VORHANDEN && !festgeschrieben(aktiv);
  btnKarte.title = !LAGEKARTE_VORHANDEN
    ? NOCH_NICHT
    : !festgeschrieben(aktiv)
      ? 'Erst nach dem Fertigstellen möglich'
      : tab
        ? `Die Lagekarte ist bereits geöffnet${tab.einsatz ? ` („${tab.einsatz}“)` : ''} – das Memo geht in diesen Tab.`
        : 'Öffnet die Lagekarte in einem neuen Tab.';
  if (!LAGEKARTE_VORHANDEN) $('btn-verbinden').title = NOCH_NICHT;
}

function karteNeuerTab(m: Memo): void {
  // Fenster direkt im Klick öffnen, sonst blockiert der Browser das Pop-up.
  // Der feste Fenstername sorgt dafür, dass ein von hier geöffneter Tab wiederverwendet wird.
  const w = window.open(LAGEKARTE_ADRESSE + '#memo-empfang', LAGEKARTE_FENSTER);
  if (!w) {
    fehler(new Error('Die Lagekarte konnte nicht geöffnet werden (Pop-up blockiert?). Alternativ die PDF speichern und dort einlesen.'));
    return;
  }
  const pdf = pdfErzeugen(m).then((r) => ({ name: dateiName(m, '.pdf'), bytes: r.bytes }));
  void mitKnopf(btnKarte, async () => {
    melden('Lagekarte wird geöffnet …');
    const r = await anLagekarteUebergeben(w, pdf);
    melden((r.ok ? '✓ ' : '⚠ ') + r.text, 8000);
  });
}

function karteUebergeben(aufDiesemGeraet = false): void {
  if (!LAGEKARTE_VORHANDEN) {
    melden(NOCH_NICHT, 8000);
    return;
  }
  if (!festgeschrieben(aktiv)) {
    fehler(new Error(ERST_FERTIG));
    return;
  }
  const m = aktiv;
  if (anderesGeraet.gekoppelt && !aufDiesemGeraet) {
    void mitKnopf(btnKarte, () => anderesGeraet.uebergeben(async () => (await pdfErzeugen(m)).bytes));
    return;
  }
  if (!bruecke.vorhanden) {
    karteNeuerTab(m);
    return;
  }
  void mitKnopf(btnKarte, async () => {
    melden('Memo wird an die geöffnete Lagekarte übergeben …');
    const r = await bruecke.senden((await pdfErzeugen(m)).bytes);
    if (r) {
      melden((r.ok ? '✓ ' : '⚠ ') + r.text + (r.ok ? ' Die Lagekarte ist bereits in einem Tab geöffnet – bitte dorthin wechseln.' : ''), 10000);
      return;
    }
    melden('Die Lagekarte ist nicht mehr geöffnet. Bitte noch einmal „→ An Lagekarte übergeben“ tippen – sie öffnet sich dann neu.', 8000);
  });
}
const anderesGeraet = lagekarteGeraet({ app: 'memo', melden, lokal: () => karteUebergeben(true) });
btnKarte.addEventListener('click', () => karteUebergeben());

$('btn-loeschen').addEventListener('click', () => {
  $('loeschen-name').textContent = bezeichnung(aktiv);
  $<HTMLDialogElement>('dlg-loeschen').showModal();
});
$('loeschen-abbrechen').addEventListener('click', () => $<HTMLDialogElement>('dlg-loeschen').close());
$('loeschen-sichern').addEventListener('click', () => btnPdf.click());
$('loeschen-ok').addEventListener('click', () => {
  speicher.loesche(aktiv.id);
  $<HTMLDialogElement>('dlg-loeschen').close();
  const rest = speicher.alle();
  const naechste = rest[0] ?? speicher.leer(naechsteNr(rest));
  if (!rest.length) speicher.speichere(naechste);
  laden(naechste.id);
  melden('Memo gelöscht.');
});

const btnAlle = $<HTMLButtonElement>('btn-alle-sichern');
btnAlle.addEventListener('click', () =>
  void mitKnopf(btnAlle, async () => {
    const blob = new Blob([dateiInhalt(speicher.alle())], { type: 'application/json' });
    herunterladen(blob, `Memos_Sicherung_${datumTaktisch(new Date())}.memo.json`);
  })
);
$<HTMLInputElement>('datei-import').addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  const datei = input.files?.[0];
  input.value = '';
  if (datei) dateiEinlesen(datei).catch(fehler);
});

$('btn-qr-lesen').addEventListener('click', qrLesenOeffnen);
$('qrl-kamera-btn').addEventListener('click', () => {
  if (leser.aktiv) {
    leserStoppen();
    return;
  }
  $('qrl-kamera').hidden = false;
  $('qrl-kamera-btn').textContent = '■ Kamera stoppen';
  leser.starten().catch((e: unknown) => {
    leserStoppen();
    qrlStatus('Kamera nicht verfügbar: ' + (e instanceof Error ? e.message : String(e)), true);
  });
});
$<HTMLInputElement>('qrl-datei').addEventListener('change', (ev) => {
  const input = ev.target as HTMLInputElement;
  const dateien = [...(input.files ?? [])];
  input.value = '';
  void (async () => {
    for (const d of dateien) {
      const t = await codeAusDatei(d).catch(() => null);
      if (t) codeVerarbeiten(t);
      else qrlStatus(`In „${d.name}“ wurde kein QR-Code gefunden.`, true);
    }
  })();
});

// ---------- Handy als Scanner (PC-Seite) ----------

let empfaenger: Empfaenger | null = null;

function handyStatus(text: string, art: 'ok' | 'fehler' | '' = ''): void {
  const s = $('qrl-handy-status');
  s.textContent = text;
  s.className = 'qrl-status' + (art ? ' ' + art : '');
}

function handyBeenden(): void {
  empfaenger?.beenden();
  empfaenger = null;
  $('qrl-handy').hidden = true;
  $('qrl-handy-btn').hidden = false;
}

async function handyKoppeln(): Promise<void> {
  if (leser.aktiv) leserStoppen();
  $('qrl-handy').hidden = false;
  $('qrl-handy-btn').hidden = true;
  $('qrl-handy-qr').innerHTML = '';
  handyStatus('Verbindung wird vorbereitet …');
  try {
    empfaenger = await empfangen({
      verbunden: (geraet) => handyStatus(`✓ Handy verbunden (${geraet}) – QR-Codes jetzt mit dem Handy scannen.`, 'ok'),
      getrennt: () => handyStatus('Handy getrennt. Zum erneuten Verbinden den Code noch einmal scannen.'),
      fehler: (t) => handyStatus(t, 'fehler'),
      code: (text) => {
        letzterCode = '';
        codeVerarbeiten(text);
        const st = $('qrl-status');
        return { ok: !st.classList.contains('fehler'), text: st.textContent || 'Übertragen.' };
      },
    });
    $('qrl-handy-qr').innerHTML = qrSvg(scannerAdresse(empfaenger.kennung));
    handyStatus('Warte auf das Handy …');
  } catch (e) {
    handyStatus(e instanceof Error ? e.message : String(e), 'fehler');
  }
}

$('qrl-handy-btn').addEventListener('click', () => void handyKoppeln());
$('qrl-handy-ende').addEventListener('click', handyBeenden);

// ---------- Scanner-Modus (Handy-Seite) ----------

let sender: Sender | null = null;
let fsLeser: KameraLeser | null = null;
let fsLetzter = '';

function fsStatus(text: string, art: 'ok' | 'fehler' | '' = ''): void {
  const s = $('fs-status');
  s.textContent = text;
  s.className = 'qrl-status' + (art ? ' ' + art : '');
}

function fsKameraStarten(): void {
  if (!fsLeser || fsLeser.aktiv) return;
  $('fs-kamera').hidden = false;
  $('fs-kamera-btn').hidden = true;
  fsLeser.starten().catch((e: unknown) => {
    $('fs-kamera').hidden = true;
    $('fs-kamera-btn').hidden = false;
    fsStatus('Kamera nicht verfügbar: ' + (e instanceof Error ? e.message : String(e)), 'fehler');
  });
}

function scannerModus(kennung: string): void {
  $<HTMLDialogElement>('dlg-fernscanner').showModal();
  fsLeser = new KameraLeser($<HTMLVideoElement>('fs-video'), (text) => {
    if (text === fsLetzter || !sender) return;
    fsLetzter = text;
    sender.senden(text);
    fsStatus('Gesendet – warte auf den PC …');
  });
  verbinden(kennung, {
    verbunden: () => {
      fsStatus('✓ Mit dem PC verbunden – QR-Code vor die Kamera halten.', 'ok');
      fsKameraStarten();
    },
    getrennt: () => {
      fsStatus('Verbindung zum PC beendet.', 'fehler');
      fsLeser?.stoppen();
    },
    fehler: (t) => fsStatus(t, 'fehler'),
    antwort: (ok, text) => {
      fsStatus(`${ok ? '✓' : '⚠'} PC: ${text}`, ok ? 'ok' : 'fehler');
      $('fs-liste').insertAdjacentHTML('afterbegin', `<li>${ok ? '✓' : '⚠'} <span>${esc(text)}</span></li>`);
      if (navigator.vibrate) navigator.vibrate(ok ? 80 : [60, 60, 60]);
      if (!ok) setTimeout(() => (fsLetzter = ''), 2500);
    },
  })
    .then((s) => (sender = s))
    .catch((e: unknown) => fsStatus(e instanceof Error ? e.message : String(e), 'fehler'));
}

$('fs-kamera-btn').addEventListener('click', fsKameraStarten);
$('fs-ende').addEventListener('click', () => {
  fsLeser?.stoppen();
  sender?.beenden();
  sender = null;
  history.replaceState(null, '', location.pathname + location.search);
  $<HTMLDialogElement>('dlg-fernscanner').close();
});
$<HTMLDialogElement>('dlg-fernscanner').addEventListener('cancel', (ev) => ev.preventDefault());

const dlgQr = $<HTMLDialogElement>('dlg-qr-lesen');
dlgQr.addEventListener('close', () => {
  leserStoppen();
  handyBeenden();
});
$('qrl-abbrechen').addEventListener('click', () => dlgQr.close());
$('qrl-uebernehmen').addEventListener('click', () => {
  const texte = [...gefunden.values()].map(uebernehmen);
  dlgQr.close();
  melden(texte.join(' '), 7000);
});

// ---------- Start ----------

function start(): void {
  const liste = speicher.alle();
  const gemerkt = localStorage.getItem(AKTIV_SCHLUESSEL);
  let m = liste.find((e) => e.id === gemerkt) ?? liste[0];
  if (!m) {
    m = speicher.leer(naechsteNr(liste));
    speicher.speichere(m);
  }
  aktiv = m;
  laden(m.id);

  // Handy als Scanner für einen PC: #scanner=…
  const scannerKennung = scannerKennungAusAdresse(location.hash);
  if (scannerKennung) scannerModus(scannerKennung);

  // Weitergabe per Link: #m=… (komplett) oder #q=… (Teil eines mehrteiligen QR-Codes)
  const hash = location.hash;
  if (/#[mq]=/.test(hash)) {
    history.replaceState(null, '', location.pathname + location.search);
    try {
      const g = lesen(hash);
      if (g.art === 'memo') melden(uebernehmen(g.memo), 7000);
      else {
        qrLesenOeffnen();
        teilAufnehmen(g.teil);
      }
    } catch (e) {
      fehler(e);
    }
  }
}

start();

if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register(import.meta.env.BASE_URL + 'sw.js').catch(() => undefined);
}
