// Einzel-Reels: node render.mjs reels.json outdir → outdir/<k>/fNNN.png + list.txt (ffmpeg concat), outdir/meta.json (Wellenform-Lage)
// Layout seit 23.10.2026 (Cy, nach Varianten V0–V5): Titelbild = Bild 0 (Rubrik + ganze Schlagzeile, farbig, keine Marke),
// Margareth spricht sofort; in ~0,45 s gleitet die Schlagzeile nach oben und wird kleiner (gleiche Zeilenumbrüche, nur skaliert),
// darunter der Sprechtext Satz für Satz (gesprochenes Wort hervorgehoben), darunter die Wellenform (baut yt.py mit ffmpeg).
// Farben: Sport immer pink, sonst dunkel/hell im Wechsel (Worker: reelThemes). Pink bleibt überall Akzent.
// Sichtbereich: Instagram-Feed schneidet auf 4:5 (y 285–1635), Vollbild deckt oben ~250 px, unten ab ~1480 und rechts ab x ~940 ab
// → alles im Bereich y 340–1470, x 84–880, vertikal zentriert. Platz für den längsten Satz fest reserviert (nichts springt).
// reels.json = { reels: [{ k, kicker, head, theme, list?, caps: [{ text, dur, wt? }], gap, end: { text, dur, w?, type? } }] }
//   end.type "folgen" (13.11.2026): Einblendung «Folg @newsmag.ch» unter dem Text – seit 19.11.2026 aus (Cy: nicht klickbar, überflüssig).
//   list (Runden-Reel, 11.11.2026): alle Sätze stehen als Liste untereinander (Resultate), der gesprochene ist hervorgehoben,
//   Gesagtes voll, Kommendes gedämpft; Sätze mit leerem text werden nur gesprochen (Einleitung).
//   wt = Wortanfänge (s, ab Reel-Beginn) aus den ElevenLabs-Zeitstempeln; fehlen sie, wird nach Zeichenlänge geschätzt.
//   bg (18.11.2026, Plakat = Entwurf C auf newsmag.ch/bildtest/reel, von Cy freigegeben): Pfad zu einem Riso-Bild 1080×1920 →
//   eigener Aufbau 1:1 wie der Entwurf (renderPoster): Bild randlos, Papier-Verlauf unten, Rubrik-Chip in Rubrikfarbe mit kleinem
//   Equalizer (weiche Schlaufe, yt.py legt sie über), Schlagzeile Archivo 900 (76 → 56 px), Sprechtext 52 px (Entwurf 44, Cy: grösser), keine Wellenform (yt.py: nowave).
import { chromium } from 'playwright';
import fs from 'fs';

const [, , file, out] = process.argv;
const R = JSON.parse(fs.readFileSync(file, 'utf8'));
const b64 = p => fs.readFileSync(new URL(p, import.meta.url)).toString('base64');
const mono = b64('../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-500-normal.woff2');
const font = b64('../node_modules/@fontsource-variable/archivo/files/archivo-latin-wdth-normal.woff2');
const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
const GLIDE = 0.45, HOLD = 0.25, HOLD_P = 1.5, MAXL = 3, FPS = 30, TOP_SAFE = 340, BOT_SAFE = 1470, CAP_GAP = 56, WAVE_GAP = 44, WAVE_H = 70, FOLLOW_GAP = 40, FOLLOW_H = 44;
// [Hintergrund, Schrift, Akzent in der Schlagzeile, Chip-Hintergrund, Chip-Schrift, Wellenform, Deckkraft «kommt noch»]
const TH = {
  pink: ['#FF00A6', '#14161A', '#FFFFFF', '#14161A', '#FFFFFF', '#14161A', '80'],
  hell: ['#F4F5F7', '#14161A', '#FF00A6', '#FF00A6', '#14161A', '#FF00A6', '66'],
  dunkel: ['#14161A', '#F4F5F7', '#FF00A6', '#FF00A6', '#14161A', '#FF00A6', '66'],
};
const ease = p => p < .5 ? 4 * p * p * p : 1 - Math.pow(-2 * p + 2, 3) / 2;
const css = `
@font-face{font-family:M;src:url(data:font/woff2;base64,${mono}) format('woff2')}
@font-face{font-family:A;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900;font-stretch:62% 125%}
*{margin:0;box-sizing:border-box}
html,body{width:1080px;height:1920px;overflow:hidden}
body{font-family:A;position:relative}
#blk{position:absolute;left:84px;width:912px;transform-origin:left top}
.chip{display:inline-block;font-family:M;font-weight:500;font-size:30px;letter-spacing:.14em;text-transform:uppercase;padding:8px 16px;margin-bottom:34px}
#ch{font-weight:900;font-stretch:68%;font-variation-settings:'wdth' 68,'wght' 900;text-transform:uppercase;line-height:.9;text-wrap:balance;font-size:190px}
#ch em{font-style:normal}
#cap{position:absolute;left:84px;right:200px;font-size:60px;font-weight:600;font-stretch:90%;line-height:1.22;text-wrap:balance;overflow-wrap:anywhere}
#cap .n{font-weight:800}
#cap.list{font-size:56px;line-height:1.3;text-wrap:wrap}
#cap.list div{margin-bottom:6px}
#fol{position:absolute;left:84px;font-family:M;font-weight:500;font-size:34px;line-height:44px;letter-spacing:.04em}
`;
const headHtml = (h, acc) => { let pink = false; return String(h).split(/(\*)/).map(t => { if (t === '*') { pink = !pink; return ''; } return pink ? `<em style="color:${acc}">${esc(t)}</em>` : esc(t); }).join(''); };
// Wörter eines Satzes mit Startzeit: aus Zeitstempeln (wt) oder nach Zeichenlänge geschätzt
function timed(text, t0, t1, wt) {
  const w = String(text).split(/\s+/).filter(Boolean);
  if (wt && wt.length) return w.map((x, i) => ({ w: x, s: Math.max(t0, Math.min(t1, wt[Math.min(wt.length - 1, Math.floor(i * wt.length / w.length))])) }));
  const l = w.map(x => x.length + 1.5), tot = l.reduce((a, b) => a + b, 0) || 1; let t = t0;
  return w.map((x, i) => { const s = t; t += l[i] / tot * (t1 - t0); return { w: x, s }; });
}

// ---- Plakat (Entwurf C) ----
const RUB_C = { schweiz: '#D52B1E', international: '#2F5DA8', ausland: '#2F5DA8', 'kultur und wissen': '#B0660E', wirtschaft: '#7A4FB0', digital: '#3F5468', technik: '#66741C', kultur: '#B0660E', wissen: '#0F7C8C', medien: '#6E5A4A' };
const PAPER = '241,236,226', INK = '#1D1B19';
const pcss = `
@font-face{font-family:A;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900;font-stretch:62% 125%}
*{margin:0;box-sizing:border-box}html,body{width:1080px;height:1920px;overflow:hidden}body{font-family:A;position:relative;background:rgb(${PAPER})}
#bgi{position:absolute;left:0;top:0;width:1080px;height:1920px;object-fit:cover}
#fd{position:absolute;left:0;right:0;bottom:0;background:linear-gradient(to bottom,rgba(${PAPER},0) 0%,rgba(${PAPER},.88) 14%,rgb(${PAPER}) 24%)}
.pc{position:absolute;left:84px;display:flex;align-items:center;gap:16px;font-weight:800;font-size:34px;letter-spacing:.06em;text-transform:uppercase;padding:12px 22px;color:#fff}
.eq{display:inline-flex;align-items:flex-end;gap:5px;height:30px;width:43px}.eq i{display:block;width:7px;border-radius:2px;background:#fff}
.ph{position:absolute;left:84px;width:796px;font-weight:900;letter-spacing:-.02em;line-height:1.04;color:${INK}}
.pt{position:absolute;left:84px;width:796px;font-weight:600;font-size:52px;line-height:1.28;color:${INK}}
#fol{position:absolute;left:84px;font-family:A;font-weight:600;font-size:34px;color:${INK}}
`;
// Papierrand des Riso-Bilds finden (19.11.2026, Cy: im Vollbild oben ein «unschöner Balken»): FLUX setzt das Motiv als Druck mit
// Papierrand oben und seitlich auf das Blatt. Gesucht wird der Motiv-Kasten (Zeilen/Spalten, die deutlich vom Papier abweichen);
// das Bild wird so skaliert/verschoben, dass das Motiv oben und seitlich randlos ist. Unten bleibt Papier (Verlauf deckt).
async function motifBox(pg, bgImg) {
  await pg.setContent('<canvas id=c></canvas>');
  return pg.evaluate(async src => {
    const im = new Image(); im.src = src; await im.decode();
    const W = 216, H = Math.round(W * im.naturalHeight / im.naturalWidth), c = document.getElementById('c'); c.width = W; c.height = H;
    const x = c.getContext('2d'); x.drawImage(im, 0, 0, W, H); const d = x.getImageData(0, 0, W, H).data;
    const px = (i, j) => { const o = (j * W + i) * 4; return [d[o], d[o + 1], d[o + 2]]; };
    // Papierfarbe: Median der beiden oberen Ecken
    const pp = []; for (let j = 1; j < 6; j++) for (const i of [1, 2, 3, W - 4, W - 3, W - 2]) pp.push(px(i, j));
    const paper = [0, 1, 2].map(k => pp.map(p => p[k]).sort((a, b) => a - b)[pp.length >> 1]);
    const off = (i, j) => { const p = px(i, j); return Math.abs(p[0] - paper[0]) + Math.abs(p[1] - paper[1]) + Math.abs(p[2] - paper[2]) > 45; };
    const half = Math.round(H * 0.55);
    const row = j => { let n = 0; for (let i = 0; i < W; i++) n += off(i, j); return n / W; };
    const col = i => { let n = 0; for (let j = 0; j < half; j++) n += off(i, j); return n / half; };
    let t = 0; while (t < H * 0.25 && row(t) < 0.35) t++;
    let l = 0; while (l < W * 0.2 && col(l) < 0.35) l++;
    let r = W - 1; while (r > W * 0.8 && col(r) < 0.35) r--;
    if (t >= H * 0.25) t = 0; if (l >= W * 0.2) l = 0; if (r <= W * 0.8) r = W - 1;
    const k = im.naturalWidth / W, m = 2; // 2 Raster-Pixel Sicherheitsrand (fransige Druckkante)
    return { w: im.naturalWidth, h: im.naturalHeight, t: Math.max(0, t + (t ? m : 0)) * k, l: Math.max(0, l + (l ? m : 0)) * k, r: Math.min(W, r + 1 - (r < W - 1 ? m : 0)) * k };
  }, 'data:image/jpeg;base64,' + bgImg);
}

// Equalizer im Chip: weich wie im Entwurf (CSS «w» 0,9 s ease-in-out 18 → 90 %, Versatz 0/.25/.5/.15 s). Bis zum Ende des Gleitens
// steckt er im Bild (pro Bild nach Zeit), danach legt yt.py eine fertige 30-fps-Schlaufe (eq/eNN.png) darüber. Vorher wechselte er
// pro Wort zufällig → wirkte ruckelnd wie ein Ladefehler (Cy 19.11.2026).
const EQ_P = 0.9, EQ_D = [0, .25, .5, .15];
const eqH = tt => EQ_D.map(dl => { const ph = (((tt + dl) % EQ_P) + EQ_P) % EQ_P / EQ_P; return 18 + 72 * (0.5 - 0.5 * Math.cos(2 * Math.PI * ph)); });
const eqBars = tt => eqH(tt).map(h => `<i style="height:${h.toFixed(1)}%"></i>`).join('');

async function renderPoster(pg, r, bgImg) {
  const chipC = r.theme === 'pink' ? '#FF00A6' : RUB_C[String(r.kicker || '').toLowerCase()] || '#14161A';
  const head = String(r.head).replace(/\*/g, '');
  // Sätze mit Wortzeiten; lange Sätze werden in Häppchen von höchstens MAXL Zeilen geteilt (19.11.2026, Cy: «nicht alles nach oben
  // gequetscht» – der Platz richtet sich nach dem längsten Häppchen, vorher nach dem längsten Satz, z. B. 5 Zeilen)
  const sl = []; let t = 0;
  for (const [ci, c] of r.caps.entries()) { sl.push([timed(c.text, t, t + c.dur, c.wt), ci]); t += c.dur; }
  const V_END = t, E0 = V_END + (r.gap || 0.35), T_END = E0 + (r.end ? r.end.dur : 0) + 0.6;
  if (r.end) sl.push([timed(r.end.text, E0, E0 + r.end.dur, r.end.w && r.end.w.map(x => E0 + x)), -1]);
  await pg.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${pcss}</style></head><body><div class="pt" id="pt"></div></body></html>`);
  await pg.evaluate(() => document.fonts.ready);
  const cuts = await pg.evaluate(([L, maxl]) => {
    const p = document.getElementById('pt'), lh = 52 * 1.28, fits = w => { p.textContent = w.join(' '); return p.offsetHeight <= maxl * lh + 4; };
    return L.map(w => {
      if (fits(w)) return [w.length];
      let n = 0; for (let i = 0; i < w.length;) { let j = i + 1; while (j < w.length && fits(w.slice(i, j + 1))) j++; i = j; n++; } // gierig: Anzahl Häppchen
      for (; ; n++) { // gleichmässig auf n Häppchen verteilen, bevorzugt nach Satzzeichen
        const out = []; let i = 0, ok = true;
        for (let k = 0; k < n; k++) {
          let j = k === n - 1 ? w.length : Math.round((k + 1) * w.length / n);
          for (const d of [0, 1, -1, 2, -2]) { const q = j + d; if (k < n - 1 && q > i + 1 && q < w.length && /[,;:–]$/.test(w[q - 1])) { j = q; break; } }
          if (!fits(w.slice(i, j))) { ok = false; break; } out.push(j - i); i = j;
        }
        if (ok) return out;
        if (n > w.length) return [w.length];
      }
    });
  }, [sl.map(([ws]) => ws.map(x => x.w)), MAXL]);
  const ev = [];
  sl.forEach(([ws, ci], si) => { let i = 0; for (const n of cuts[si]) { const ch = ws.slice(i, i + n); ch.forEach((x, j) => ev.push([x.s, ch, j, ci])); i += n; } });
  ev.sort((a, b) => a[0] - b[0]);
  const fol = false; // «Folg @newsmag.ch» als Einblendung weg (19.11.2026, Cy: nicht klickbar, Hinweise gibt es genug; Endsatz bleibt gesprochen + als Text)
  const mb = await motifBox(pg, bgImg), bs = 1080 / (mb.r - mb.l); // Motiv randlos auf 1080 Breite
  const bgCss = `left:${(-mb.l * bs).toFixed(1)}px;top:${(-mb.t * bs).toFixed(1)}px;width:${(mb.w * bs).toFixed(1)}px;height:${(mb.h * bs).toFixed(1)}px`;
  // Masse wie im Entwurf: Höhe der Schlagzeile bei 76/56 px und des längsten Satzes bei 52 px (Breite 796)
  await pg.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${pcss}</style></head><body><div class="ph" id="h76" style="font-size:76px">${esc(head)}</div><div class="ph" id="h56" style="font-size:56px">${esc(head)}</div><div class="pt" id="pt"></div></body></html>`);
  await pg.evaluate(() => document.fonts.ready);
  const sents = [...new Set(ev.map(e => e[1].map(x => x.w).join(' ')))];
  const M = await pg.evaluate(ss => { const p = document.getElementById('pt'); let m = 0; for (const x of ss) { p.textContent = x; m = Math.max(m, p.offsetHeight); } return { h76: document.getElementById('h76').offsetHeight, h56: document.getElementById('h56').offsetHeight, th: m }; }, sents);
  const SAFE = 1470, folH = fol ? 60 : 0;
  // Bild 0: Chip 1130, Schlagzeile +100 (76 px); danach Chip 1020, Schlagzeile +92 (56 px), Text +28 – nach oben verschoben, falls unten zu knapp
  // (19.11.2026: Chip → Schlagzeile vorher +80/+70, Cy: zu wenig Abstand)
  const HG0 = 100, HG1 = 92;
  const yc0 = Math.min(1130, SAFE - HG0 - M.h76), yc1 = Math.min(1020, SAFE - (HG1 + M.h56 + 28 + M.th + folH));
  const fade0 = 48, fade1 = Math.round((1920 - yc1 + 90) / 19.2);
  const capH = (ws, j) => ws.map((x, q) => `<span style="opacity:${q <= j ? 1 : .32}">${esc(x.w)}</span>`).join(' ');
  const page = (p, w, tt) => {
    const e = ease(p), yc = yc0 + (yc1 - yc0) * e, fsz = 76 + (56 - 76) * e, yh = yc + HG0 + (HG1 - HG0) * e, yt = yc1 + HG1 + M.h56 + 28;
    const op = Math.max(0, (p - .85) / .15), fd = fade0 + (fade1 - fade0) * e, end = w && w[2] === -1;
    return `<!doctype html><html><head><meta charset="utf-8"><style>${pcss}</style></head><body>
      <img id="bgi" style="${bgCss}" src="data:image/jpeg;base64,${bgImg}"><div id="fd" style="height:${fd}%"></div>
      <div class="pc" style="top:${yc}px;background:${chipC}"><span class="eq" id="eq">${tt == null ? '' : eqBars(tt)}</span>${esc(r.kicker || 'Newsmag')}</div>
      <div class="ph" style="top:${yh}px;font-size:${fsz}px">${esc(head)}</div>
      <div class="pt" style="top:${yt}px;opacity:${op}">${w ? capH(w[0], w[1]) : ''}</div>
      ${fol && end ? `<div id="fol" style="top:${yt + M.th + 18}px">Folg <span style="color:#FF00A6">@newsmag.ch</span></div>` : ''}</body></html>`;
  };
  // Bild-Liste: [Gleit-Fortschritt, Wort, Dauer, Zeit für den Equalizer (null = leer, Schlaufe von yt.py)]
  // Titelbild steht HOLD_P = 1,5 s (19.11.2026, Cy: erst den Titel lesen), Margareth spricht trotzdem sofort (keine stille Pause am Anfang)
  const frames = [[0, null, HOLD_P, null]], nG = Math.round(GLIDE * FPS), at = tt => ev.filter(x => x[0] <= tt).at(-1);
  for (let i = 1; i <= nG; i++) { const e = at(HOLD_P + i / FPS); frames.push([i / nG, e ? [e[1], e[2], e[3]] : null, 1 / FPS, HOLD_P + i / FPS]); }
  const t1 = HOLD_P + GLIDE + 1 / FPS, first = at(t1);
  const seq = [...(first ? [[t1, first[1], first[2], first[3]]] : []), ...ev.filter(x => x[0] > t1)];
  for (let i = 0; i < seq.length; i++) frames.push([1, [seq[i][1], seq[i][2], seq[i][3]], (i + 1 < seq.length ? seq[i + 1][0] : T_END) - seq[i][0], null]);
  const dir = `${out}/${r.k}`; fs.mkdirSync(dir, { recursive: true });
  const list = [];
  // Lage des Equalizers im Endzustand messen, Schlaufe (27 Bilder = 0,9 s) mit Phase ab t = 0 rendern
  const EQ_T0 = +(HOLD_P + GLIDE).toFixed(3); // = Beginn des ersten Bilds nach dem Gleiten
  const eqAt = async p => { await pg.setContent(page(p, null, 0)); await pg.evaluate(() => document.fonts.ready);
    return pg.evaluate(() => { const b = document.getElementById('eq').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; }); };
  const eqR = await eqAt(1), eqY0 = (await eqAt(0)).y; // Schlaufe auch während das Titelbild steht (Lage y0 bis HOLD_P)
  fs.mkdirSync(`${dir}/eq`, { recursive: true });
  const nEq = Math.round(EQ_P * FPS);
  for (let i = 0; i < nEq; i++) {
    await pg.setContent(`<!doctype html><html><head><style>${pcss}html,body{width:${eqR.w}px;height:${eqR.h}px;background:transparent}.eq{position:absolute;left:0;top:0}</style></head><body style="background:transparent"><span class="eq">${eqBars(i / FPS)}</span></body></html>`);
    await pg.screenshot({ path: `${dir}/eq/e${String(i).padStart(2, '0')}.png`, omitBackground: true, clip: { x: 0, y: 0, width: eqR.w, height: eqR.h } });
  }
  for (const [i, [p, w, dur, tt]] of frames.entries()) {
    await pg.setContent(page(p, w, tt)); await pg.evaluate(() => document.fonts.ready);
    const name = `f${String(i).padStart(3, '0')}.png`; await pg.screenshot({ path: `${dir}/${name}` });
    list.push(`file '${name}'\nduration ${Math.max(dur, 0.02).toFixed(3)}`);
  }
  list.push(list.at(-1).split('\n')[0]);
  fs.writeFileSync(`${dir}/list.txt`, list.join('\n') + '\n');
  return { k: r.k, v: +V_END.toFixed(3), e0: +E0.toFixed(3), T: +T_END.toFixed(3), waveY: 0, wave: INK, nowave: true, eq: { ...eqR, t0: EQ_T0, n: nEq, y0: eqY0, h0: HOLD_P } };
}

// ---- Duoton (21.11.2026, Cy: «Newsmag Instagram wird wieder Typo. Riso weg.»; docs/social.md «Reels im Duoton-Look») ----
// r.duo = { kz, rub, heikel, aufmacher, credit, kind }, r.img = Graustufenbild (optional).
// Fassung 2 (21.11.2026 abends, Cy): kein Logo, keine Ausgabe («am Mittag» sagt im Feed niemandem etwas), kein «Aufmacher», keine Medienzahl;
// Schrift so gross wie möglich; Bild läuft mit Verlauf hinter den Text statt harter Kante (wie die neue Website).
// Aufbau: Duoton-Bild randlos oben (multiply auf der Rubrikfarbe), Verlauf in die Fläche; Chip (Rubrik/Sportart + Equalizer) + Kurzzeile riesig;
// nach HOLD_P gleitet der Block nach oben, Kurzzeile kleiner, Sprechtext Wort für Wort. Pink = wichtigstes Thema der Folge (wie der pinke
// Aufmacher der Website, ohne Wort), Schwarz = heikel. Ränder: Text x 72–900, y bis 1450; oben nur Bild; unten nur Rubrikwort als Dekor.
const DUO_C = { // [Fläche, Schrift] – Farbstand 21.11.2026 (docs/website.md «Farben neu»)
  aufmacher: ['#FF00A6', '#14161A'], schweiz: ['#E30613', '#FFFFFF'], international: ['#3D74FF', '#FFFFFF'], ausland: ['#3D74FF', '#FFFFFF'],
  wirtschaft: ['#FF6A00', '#14161A'], sport: ['#00F07A', '#14161A'], kultur: ['#9D4BFF', '#FFFFFF'], medien: ['#9D4BFF', '#FFFFFF'],
  entertainment: ['#FFE500', '#14161A'], digital: ['#00D9E8', '#14161A'], technik: ['#C9CED6', '#14161A'], wissen: ['#C9CED6', '#14161A'],
  heikel: ['#14161A', '#FFFFFF'] };
const DUO_DECO = { international: 'International', schweiz: 'Schweiz', wirtschaft: 'Wirtschaft', sport: 'Sport', kultur: 'Kultur', medien: 'Medien',
  entertainment: 'Entertainment', digital: 'Digital', technik: 'Technik', wissen: 'Wissen', ausland: 'International' };
// IMG0/IMG1 = Bildhöhe Titel/Sprechen, FD = Verlauf (Anteil der Bildhöhe: ab .. bis deckend), KZ = grösste Kurzzeile, CAP = Sprechtext
// Ränder (22.11.2026, Cy): Handys mit 19,5:9 schneiden im Vollbild links und rechts je ~100 px ab → Text beginnt auf der Linie des
// Profilbilds unten links (x 136) und endet vor der Knopfspalte (x 876); Sprechtext kleiner (84 → 68 → 60 px); Titel bleibt in der Sprechphase mind. 1,6× so gross wie der Sprechtext
const D = { L: 136, W: 740, IMG0: 1240, IMG1: 820, FD: [0.42, 0.9], KZ: 210, KZMIN: 96, KZ1: 0.56, KZCAP: 1.6, CAP: 60, CAPLH: 1.14, MAXL: 4, BOT: 1450, Y1MIN: 470, Y1MAX: 700, HOLD: 2.6, GLIDE: 0.6 };
const dcss = `
@font-face{font-family:M;src:url(data:font/woff2;base64,${mono}) format('woff2')}
@font-face{font-family:A;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900;font-stretch:62% 125%}
*{margin:0;box-sizing:border-box}html,body{width:1080px;height:1920px;overflow:hidden}body{font-family:A;position:relative}
#im{position:absolute;left:0;top:0;width:1080px;overflow:hidden}
#im img{width:100%;height:100%;object-fit:cover;object-position:50% 18%;display:block}
#im .fd{position:absolute;inset:0}
#cr{position:absolute;right:118px;top:330px;writing-mode:vertical-rl;transform:rotate(180deg);font-family:M;font-size:18px;letter-spacing:.03em;opacity:.55;white-space:nowrap}
#dc{position:absolute;left:44px;bottom:-44px;font-weight:900;font-stretch:70%;font-variation-settings:'wdth' 70,'wght' 900;text-transform:uppercase;font-size:330px;line-height:.8;opacity:.12;white-space:nowrap}
#tx{position:absolute;left:${D.L}px;width:${D.W}px}
#kn{position:absolute;left:50%;transform:translate(-50%,-50%);font-weight:900;font-stretch:66%;font-variation-settings:'wdth' 66,'wght' 900;line-height:.8;white-space:nowrap;letter-spacing:-.02em}
.ch{display:inline-flex;align-items:center;gap:16px;padding:8px 20px;border-radius:10px;font-family:M;font-weight:500;font-size:34px;letter-spacing:.06em;text-transform:uppercase;height:60px}
.eq{display:inline-flex;align-items:flex-end;gap:6px;height:30px;width:45px}.eq i{display:block;width:9px;border-radius:2px;background:var(--eqc)}
#kz{font-weight:900;font-stretch:76%;font-variation-settings:'wdth' 76,'wght' 900;text-transform:uppercase;line-height:.88;margin-top:28px;text-wrap:balance}
#cp{position:absolute;left:${D.L}px;width:${D.W}px;font-weight:700;font-stretch:86%;font-variation-settings:'wdth' 86,'wght' 700;font-size:${D.CAP}px;line-height:${D.CAPLH};text-wrap:balance}
#cp mark{padding:0 10px;border-radius:10px;font-weight:900}
`;
async function renderDuo(pg, r, img) {
  const d = r.duo || {}, rk = String(r.rub || d.rub || r.kicker || '').toLowerCase();
  const key = d.heikel ? 'heikel' : d.aufmacher ? 'aufmacher' : (DUO_C[rk] ? rk : 'aufmacher');
  const [bgc, fgc] = DUO_C[key], dark = fgc === '#FFFFFF';
  const chipBg = dark ? '#FFFFFF' : '#14161A', chipFg = dark ? '#14161A' : '#FFFFFF';
  const markBg = dark ? '#FFFFFF' : '#14161A', markFg = dark ? '#14161A' : (key === 'aufmacher' ? '#FFFFFF' : bgc);
  const kz = String(d.kz || r.head || '').replace(/\*/g, '').trim();
  const chip = r.kicker || d.rub || 'Newsmag';
  const deco = DUO_DECO[rk] || '';
  const hasImg = !!img;
  // Ohne Bild: Kennzahl gross oben (21.11.2026, Cy: «Müsste beim Bayern-Reel nicht das grosse 1:1 oben drin stehen?») – wörtlich aus Kurzzeile bzw. Titel:
  // Resultat (3:1) vor Prozent vor Zahl mit mindestens 2 Ziffern; Ordnungszahlen («1. FC») und Jahreszahlen nicht
  const kennzahl = (() => { if (hasImg || d.heikel) return null; /* heikel: keine Riesenzahl («16» beim tödlich verunglückten 16-Jährigen) */ for (const s of [kz, String(r.head || '').replace(/\*/g, '')]) {
    const m = s.match(/\b\d{1,2}:\d{1,2}\b/) || s.match(/\b\d[\d'’.,]*\s?%/) || [...s.matchAll(/\b\d[\d'’]*(?:[.,]\d+)?\b(?!\.)/g)].map(x => x[0]).find(x => x.replace(/\D/g, '').length >= 2 && !/^(19|20)\d\d$/.test(x));
    if (m) return String(Array.isArray(m) ? m[0] : m).replace(/\s+/g, ''); } return null; })();
  const imgTag = hasImg ? `<img src="data:image/jpeg;base64,${img}" style="${d.heikel ? 'filter:contrast(1.08) brightness(.86)' : 'mix-blend-mode:multiply'}">` : '';
  const fade = `linear-gradient(to bottom,${bgc}00 0%,${bgc}00 ${D.FD[0] * 100}%,${bgc}D9 ${((D.FD[0] + D.FD[1]) / 2) * 100}%,${bgc} ${D.FD[1] * 100}%)`;
  const sl = []; let t = 0;
  for (const [ci, c] of r.caps.entries()) { sl.push([timed(c.text, t, t + c.dur, c.wt), ci]); t += c.dur; }
  const V_END = t, E0 = V_END + (r.gap || 0.35), T_END = E0 + (r.end ? r.end.dur : 0) + 0.6;
  if (r.end) sl.push([timed(r.end.text, E0, E0 + r.end.dur, r.end.w && r.end.w.map(x => E0 + x)), -1]);
  const shell = body => `<!doctype html><html><head><meta charset="utf-8"><style>${dcss}</style></head><body style="background:${bgc};color:${fgc};--eqc:${chipFg}">${body}</body></html>`;
  // Kurzzeile so gross wie möglich: passt in die Breite, höchstens 3 Zeilen, Block (Chip + Kurzzeile) über D.BOT
  await pg.setContent(shell(`<div id="tx"><span class="ch">x</span><div id="kz" style="font-size:${D.KZ}px">${esc(kz)}</div></div><div id="cp"></div>`));
  await pg.evaluate(() => document.fonts.ready);
  const K = await pg.evaluate(([max, min]) => { const h = document.getElementById('kz'), tx = document.getElementById('tx'); let s = max;
    const lines = () => Math.round(h.offsetHeight / (s * .88));
    while ((h.scrollWidth > tx.offsetWidth + 2 || lines() > 3) && s > min) { s -= 4; h.style.fontSize = s + 'px'; }
    return { fs: s, bh: tx.offsetHeight }; }, [D.KZ, D.KZMIN]);
  const cuts = await pg.evaluate(([L, maxl, fsz, lhk]) => {
    const p = document.getElementById('cp'), lh = fsz * lhk, fits = w => { p.textContent = w.join(' '); return p.offsetHeight <= maxl * lh + 4; };
    return L.map(w => {
      if (fits(w)) return [w.length];
      let n = 0; for (let i = 0; i < w.length;) { let j = i + 1; while (j < w.length && fits(w.slice(i, j + 1))) j++; i = j; n++; }
      for (; ; n++) {
        const out = []; let i = 0, ok = true;
        for (let k = 0; k < n; k++) {
          let j = k === n - 1 ? w.length : Math.round((k + 1) * w.length / n);
          for (const dd of [0, 1, -1, 2, -2]) { const q = j + dd; if (k < n - 1 && q > i + 1 && q < w.length && /[,;:–]$/.test(w[q - 1])) { j = q; break; } }
          if (!fits(w.slice(i, j))) { ok = false; break; } out.push(j - i); i = j;
        }
        if (ok) return out;
        if (n > w.length) return [w.length];
      }
    });
  }, [sl.map(([ws]) => ws.map(x => x.w)), D.MAXL, D.CAP, D.CAPLH]);
  const ev = [];
  sl.forEach(([ws, ci], si) => { let i = 0; for (const n of cuts[si]) { const ch = ws.slice(i, i + n); ch.forEach((x, j) => ev.push([x.s, ch, j, ci])); i += n; } });
  ev.sort((a, b) => a[0] - b[0]);
  // Titelbild: Block unten bündig über D.BOT; ohne Bild etwas höher (optische Mitte)
  const kz1 = hasImg || kennzahl ? D.KZ1 : 0.66;
  // Titel immer klar grösser als der Sprechtext (22.11.2026, Cy: «Titel sollte immer grösser sein, als der Text darunter»)
  const kfEnd = Math.min(K.fs, Math.max(K.fs * kz1, D.CAP * D.KZCAP));
  const y0 = hasImg || kennzahl ? D.BOT - K.bh : Math.min(D.BOT - K.bh, 760);
  // Kennzahl: so gross, wie sie in die Breite (936) und zwischen y 300 und den Titelblock passt
  let KN = null;
  if (kennzahl) { await pg.setContent(shell(`<div id="kn" style="font-size:100px">${esc(kennzahl)}</div>`)); await pg.evaluate(() => document.fonts.ready);
    const w100 = await pg.evaluate(() => document.getElementById('kn').scrollWidth); const fsz = Math.min(1000, 1040 / w100 * 100, D.IMG0 * .62 / .8);
    KN = { fs: fsz, h: fsz * .8 }; }
  // Kennzahl als Bildfläche (21.11.2026, Cy: «eher als Bildelement … Negativschrift … in der Farbe des Elements unten»): Fläche im Ton des
  // Rubrikworts (Schrift 12 % über der Rubrikfarbe), Zahl in der Rubrikfarbe ausgespart, unten Verlauf wie bei einem Foto
  const tone = `color-mix(in srgb, ${fgc} 12%, ${bgc})`;
  let y1 = D.Y1MIN;
  const capH = (ws, j) => ws.map((x, q) => { const w = esc(x.w), dig = /\d/.test(x.w) && !/^\d{1,2}\.$/.test(x.w); // Zahlen markieren, Ordnungszahlen («1. FC») nicht
    const inner = dig ? `<mark style="background:${markBg};color:${markFg}">${w}</mark>` : w; return `<span style="opacity:${q <= j ? 1 : .32}">${inner}</span>`; }).join(' ');
  const page = (p, w, tt, capTop) => {
    const e = ease(p), ih = D.IMG0 + (D.IMG1 - D.IMG0) * e, y = y0 + (y1 - y0) * e, kf = K.fs + (kfEnd - K.fs) * e, op = Math.max(0, (p - .85) / .15);
    return shell(`${KN ? `<div id="im" style="height:${ih.toFixed(1)}px;background:${tone}"><div id="kn" style="top:${(ih * .5).toFixed(1)}px;font-size:${KN.fs.toFixed(1)}px;color:${bgc}">${esc(kennzahl)}</div><div class="fd" style="background:${fade}"></div></div>` : ''}${hasImg ? `<div id="im" style="height:${ih.toFixed(1)}px;background:${bgc}">${imgTag}<div class="fd" style="background:${fade}"></div></div>` : ''}
      ${hasImg && d.credit ? `<div id="cr" style="color:${d.heikel ? '#fff' : '#14161A'}">${esc(d.credit)}</div>` : ''}
      <div id="dc" style="color:${fgc}">${esc(deco)}</div>
      <div id="tx" style="top:${y.toFixed(1)}px">
        <span class="ch" style="background:${chipBg};color:${chipFg}"><span class="eq" id="eq">${tt == null ? '' : eqBars(tt)}</span>${esc(chip)}</span>
        <div id="kz" style="font-size:${kf.toFixed(1)}px">${esc(kz)}</div>
      </div>
      <div id="cp" style="top:${capTop}px;opacity:${op}">${w ? capH(w[0], w[1]) : ''}</div>`);
  };
  // Sprechphase so tief wie möglich (21.11.2026, Cy: «nicht alles so hochgedrängt»): Platz für Block + längstes Häppchen bis D.BOT
  await pg.setContent(page(1, null, 0, 0)); await pg.evaluate(() => document.fonts.ready);
  const M = await pg.evaluate(ss => { const kb = document.getElementById('kz').getBoundingClientRect().bottom, tt = document.getElementById('tx').getBoundingClientRect().top, p = document.getElementById('cp');
    let m = 0; for (const x of ss) { p.textContent = x; m = Math.max(m, p.offsetHeight); } return { blk: Math.round(kb - tt), cap: m }; }, [...new Set(ev.map(e => e[1].map(x => x.w).join(' ')))]);
  y1 = Math.max(D.Y1MIN, Math.min(D.Y1MAX, D.BOT - (M.blk + 44 + M.cap)));
  const capTop = Math.round(y1 + M.blk + 44);
  const P = (p, w, tt) => page(p, w, tt, capTop);
  const HOLD_D = D.HOLD, GLIDE_D = D.GLIDE; // Titelbild steht länger und gleitet weicher (21.11.2026, Cy: «die grosse Titelzeile etwas wirken lassen»)
  const frames = [[0, null, HOLD_D, null]], nG = Math.round(GLIDE_D * FPS), at = tt => ev.filter(x => x[0] <= tt).at(-1);
  for (let i = 1; i <= nG; i++) { const e = at(HOLD_D + i / FPS); frames.push([i / nG, e ? [e[1], e[2], e[3]] : null, 1 / FPS, HOLD_D + i / FPS]); }
  const t1 = HOLD_D + GLIDE_D + 1 / FPS, first = at(t1);
  const seq = [...(first ? [[t1, first[1], first[2], first[3]]] : []), ...ev.filter(x => x[0] > t1)];
  for (let i = 0; i < seq.length; i++) frames.push([1, [seq[i][1], seq[i][2], seq[i][3]], (i + 1 < seq.length ? seq[i + 1][0] : T_END) - seq[i][0], null]);
  const dir = `${out}/${r.k}`; fs.mkdirSync(dir, { recursive: true });
  const list = [];
  const EQ_T0 = +(HOLD_D + GLIDE_D).toFixed(3);
  const eqAt = async p => { await pg.setContent(P(p, null, 0)); await pg.evaluate(() => document.fonts.ready);
    return pg.evaluate(() => { const b = document.getElementById('eq').getBoundingClientRect(); return { x: Math.round(b.left), y: Math.round(b.top), w: Math.round(b.width), h: Math.round(b.height) }; }); };
  const eqR = await eqAt(1), eqY0 = (await eqAt(0)).y;
  fs.mkdirSync(`${dir}/eq`, { recursive: true });
  const nEq = Math.round(EQ_P * FPS);
  for (let i = 0; i < nEq; i++) {
    await pg.setContent(`<!doctype html><html><head><style>${dcss}html,body{width:${eqR.w}px;height:${eqR.h}px;background:transparent}.eq{position:absolute;left:0;top:0}</style></head><body style="background:transparent;--eqc:${chipFg}"><span class="eq">${eqBars(i / FPS)}</span></body></html>`);
    await pg.screenshot({ path: `${dir}/eq/e${String(i).padStart(2, '0')}.png`, omitBackground: true, clip: { x: 0, y: 0, width: eqR.w, height: eqR.h } });
  }
  for (const [i, [p, w, dur, tt]] of frames.entries()) {
    await pg.setContent(P(p, w, tt)); await pg.evaluate(() => document.fonts.ready);
    const name = `f${String(i).padStart(3, '0')}.png`; await pg.screenshot({ path: `${dir}/${name}` });
    list.push(`file '${name}'\nduration ${Math.max(dur, 0.02).toFixed(3)}`);
  }
  list.push(list.at(-1).split('\n')[0]);
  fs.writeFileSync(`${dir}/list.txt`, list.join('\n') + '\n');
  return { k: r.k, v: +V_END.toFixed(3), e0: +E0.toFixed(3), T: +T_END.toFixed(3), waveY: 0, wave: fgc, nowave: true, eq: { ...eqR, t0: EQ_T0, n: nEq, y0: eqY0, h0: HOLD_D } };
}

fs.mkdirSync(out, { recursive: true });
// ---- Kreis-Reel (07.12.2026, Cy: «Ja, einbauen»; Entwurf «Newsmag Kreis-Reel», Probe Design-Files/Kreis-Reel) ----
// r.kreis = Worker /yt-kreis { rank, total, rub, c, t, kz, title, ico, hm, label, stand, ticker: [[kz,c,t]], rings: { r: [[rel,sw,op]], d: [[rel,ang,size]] } }
// r.amp = Lautstärke pro Bild (30 fps, 0–1, yt.py) für die Ton-Ringe. Durchgehend animiert → jedes Bild einzeln (JPG), plus cover.jpg (Titelbild fürs Raster).
// Aufbau in halber Grösse (540×960) gezeichnet und ×2 skaliert. Sichtbereich wie Entwurf 6: Inhalt y 270–1470, rechts frei ab x ~940.
const mono6 = b64('../node_modules/@fontsource/ibm-plex-mono/files/ibm-plex-mono-latin-600-normal.woff2');
const kcss = `
@font-face{font-family:A;src:url(data:font/woff2;base64,${font}) format('woff2');font-weight:100 900;font-stretch:62% 125%}
@font-face{font-family:M;src:url(data:font/woff2;base64,${mono}) format('woff2');font-weight:500}
@font-face{font-family:M;src:url(data:font/woff2;base64,${mono6}) format('woff2');font-weight:600}
*{margin:0;box-sizing:border-box}html,body{width:1080px;height:1920px;overflow:hidden;background:#1D2533}
#s{position:absolute;left:0;top:0;width:540px;height:960px;overflow:hidden;transform:scale(2);transform-origin:0 0;font-family:A;color:#E6EAF0}
.ab{position:absolute;border-radius:50%}.mo{font-family:M}
`;
function kreisPageJs() { // läuft im Browser: window.K (Daten), draw(t)
  const cl = v => Math.max(0, Math.min(1, v)), ease = v => 1 - Math.pow(1 - cl(v), 3), lerp = (a, b, p) => a + (b - a) * p;
  const ring = (x, y, r) => `left:${x - r}px;top:${y - r}px;width:${2 * r}px;height:${2 * r}px`;
  const esc = s => String(s ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;');
  const K = window.K, CX = 100, CY = 262, R = 66, dark = c => { const h = c.replace('#', ''); const n = parseInt(h.length === 3 ? h.split('').map(x => x + x).join('') : h, 16); return ((n >> 16 & 255) * .3 + (n >> 8 & 255) * .59 + (n & 255) * .11) < 70; };
  const RC = dark(K.c) ? '#E6EAF0' : K.c; // Ringe/Akzent: dunkle Rubrikfarbe (heikel) auf dunklem Grund → hell
  const rings = K.rings && K.rings.r.length ? K.rings : { r: [.27, .36, .45, .54, .63, .72, .81, .9, .98].map((x, i) => [x, i === 8 ? 1.6 : 1, .42 + i * .066]), d: Array.from({ length: 16 }, (_, i) => [.3 + (i * .043) % .66, i * 2.39996, .045 + (i % 3) * .012]) };
  const swiss = /class="ch"/.test(K.ico); // Schweizerkreuz: weiss direkt auf der Rubrikfläche, nie auf weissem Teller (sonst Rotes Kreuz, Cy 16.12.2026)
  const icon = /^<svg/.test(K.ico) ? K.ico.replace('<svg', `<svg width="${swiss ? 30 : 22}" height="${swiss ? 30 : 22}" fill="currentColor"`) : `<svg width="22" height="22" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.5" stroke-linecap="round" stroke-linejoin="round">${K.ico}</svg>`;
  const tag = K.rank ? `NEWS #${K.rank} VON ${K.total} · ${K.rub.toUpperCase()}` : `NEWS · ${K.rub.toUpperCase()}`;
  const A = i => K.amp.length ? K.amp[Math.max(0, Math.min(K.amp.length - 1, i))] : 0.35 + 0.25 * Math.sin(i / 4);
  const TW = String(K.title).split(/\s+/).filter(Boolean);
  window.draw = t => {
    const fi = Math.round(t * 30), END = K.E0;
    let h = '';
    // Ton-Ringe unten (folgen Margareths Stimme)
    { const BX = 270, BY = 1040;
      for (let k = 0; k < 8; k++) { const ak = A(fi - k * 2), r = 118 + k * 30 + ak * 10;
        h += `<div class="ab" style="${ring(BX, BY, r)};border:${k === 7 ? 2.5 : 1.8}px solid ${RC};opacity:${((0.16 + 0.6 * ak) * (1 - k / 10)).toFixed(3)}"></div>`;
        for (let j = 0; j < 2; j++) { const an = -Math.PI / 2 + (j ? 0.55 : -0.55) * Math.sin(t * (0.16 + k * 0.03) + k * 1.7 + j * 2.4), d = 4 + (k % 3);
          h += `<div class="ab" style="left:${BX + Math.cos(an) * r - d / 2}px;top:${BY + Math.sin(an) * r - d / 2}px;width:${d}px;height:${d}px;background:#E6EAF0;opacity:${(0.35 + 0.5 * ak).toFixed(3)}"></div>`; } }
      const a0 = A(fi); h += `<div class="ab" style="${ring(BX, BY, 96 + a0 * 8)};background:${RC};opacity:${(0.18 + 0.5 * a0).toFixed(3)}"></div>`; }
    // Kreis links oben (Live-Karten-Stil)
    const sc = lerp(2.0, 1, ease(t / 1.0)) * (1 + 0.02 * Math.sin(t * 1.4));
    h += `<div style="position:absolute;inset:0;transform-origin:${CX}px ${CY}px;transform:scale(${sc.toFixed(4)});opacity:${cl(t / 0.25)}">`;
    for (let k = 0; k < 7; k++) { const r = 70 + ((k * 24 + t * 12) % 168); h += `<div class="ab" style="${ring(CX, CY, r)};border:1.2px solid ${RC};opacity:${(0.24 * (1 - (r - 70) / 168) * cl(t)).toFixed(3)}"></div>`; }
    for (const a of K.pulses) if (t >= a && t < a + 1.4) { const p = ease((t - a) / 1.4); h += `<div class="ab" style="${ring(CX, CY, 68 + p * 60)};border:2px solid #E6EAF0;opacity:${((1 - p) * 0.6).toFixed(3)}"></div>`; }
    for (let i = 0; i < 6; i++) { const r = 78 + (i * 9) % 26, w = (0.3 + (i % 3) * 0.12) * (i % 2 ? 1 : -1), a = i * 1.05 + t * w, d = 5 + (i % 3) * 1.5, wob = 3 * Math.sin(t * 1.5 + i);
      h += `<div class="ab" style="left:${CX + Math.cos(a) * (r + wob) - d / 2}px;top:${CY + Math.sin(a) * (r + wob) - d / 2}px;width:${d}px;height:${d}px;background:#E6EAF0;opacity:${(0.9 * cl((t - 0.8 - i * 0.12) / 0.4)).toFixed(3)}"></div>`; }
    h += `<div class="ab" style="${ring(CX, CY, R)};background:${K.c};border:2.5px solid #E6EAF0"></div>`;
    for (const g of rings.r) h += `<div class="ab" style="${ring(CX, CY, g[0] * R)};border:1px solid ${K.t};opacity:${g[2]}"></div>`;
    rings.d.forEach((g, i) => { const rr = g[0] * R, w = (12 / Math.max(rr, 8)) * (i % 2 ? 1 : -1.2), a = g[1] + t * w, d = Math.max(3, g[2] * R * 1.35), r = rr + Math.sin(t * 1.8 + i);
      h += `<div class="ab" style="left:${CX + Math.cos(a) * r - d / 2}px;top:${CY + Math.sin(a) * r - d / 2}px;width:${d}px;height:${d}px;background:${K.t}"></div>`; });
    h += `<div class="ab" style="${ring(CX, CY, 20)};background:${swiss ? 'transparent' : K.t};color:${swiss ? K.t : K.c};display:flex;align-items:center;justify-content:center">${icon}</div>`;
    if (K.rank) h += `<div class="ab" style="${ring(CX + 47.5, CY - 47.5, 21)};background:#E6EAF0;border:3.5px solid #1D2533;color:#1D2533;font-weight:900;font-size:${K.rank > 9 ? 18 : 23}px;display:flex;align-items:center;justify-content:center;line-height:1">${K.rank}</div>`;
    h += `</div>`;
    // Ticker: alle Themen der Karte, nur am Anfang und am Schluss
    const tkO = t < END - 4 ? 1 - cl((t - 3.5) / 0.4) : cl((t - END) / 0.4), tkX = 40 - (t < END - 4 ? t : t - END + 0.3) * 70;
    if (tkO > 0.001 && K.ticker.length) { h += `<div style="position:absolute;left:0;right:0;top:138px;height:34px;background:#11161F;overflow:hidden;display:flex;align-items:center;opacity:${tkO.toFixed(3)}"><div style="display:flex;align-items:center;gap:20px;white-space:nowrap;padding-left:92px;transform:translateX(${tkX.toFixed(1)}px)">`;
      K.ticker.forEach((x, i) => { h += `<span style="display:flex;align-items:center;gap:7px;font-size:15px;font-weight:800;font-stretch:72%;text-transform:uppercase;color:${i === K.rank - 1 ? RC : '#E6EAF0'}"><span style="width:19px;height:19px;border-radius:50%;background:${x[1]};color:${x[2]};font-size:11px;font-weight:900;display:flex;align-items:center;justify-content:center;${dark(x[1]) ? 'box-shadow:0 0 0 1.5px #E6EAF0;' : ''}">${i + 1}</span>${esc(x[0])}</span>`; });
      h += `</div><div class="mo" style="position:absolute;left:0;top:0;bottom:0;width:80px;background:#FF00A6;color:#fff;font-size:12px;font-weight:600;display:flex;align-items:center;justify-content:center;gap:6px"><span style="width:7px;height:7px;border-radius:50%;background:#fff;opacity:${(0.4 + 0.6 * Math.abs(Math.sin(t * 2.4))).toFixed(2)}"></span>${esc(K.hm)}</div></div>`; }
    // Kopf neben dem Kreis
    h += `<div style="position:absolute;left:190px;right:32px;top:202px"><div class="mo" style="font-size:12px;font-weight:600;letter-spacing:.06em;color:rgba(230,234,240,.8)">${esc(K.label)}</div><div style="font-size:27px;font-weight:900;font-stretch:72%;text-transform:uppercase;line-height:.98;margin-top:8px">Was die Schweiz gerade beschäftigt</div><div class="mo" style="font-size:12px;font-weight:600;letter-spacing:.1em;color:${RC};margin-top:10px;opacity:${cl((t - 0.8) / 0.4)}">${esc(tag)}</div></div>`;
    // Titel + Sprechtext
    let words = '', subO = 0;
    const cc = K.chunks.filter(c => t >= c.t0 - 0.06).at(-1); // laufendes Häppchen (das nächste übernimmt nahtlos)
    if (cc && t < cc.t1 + 0.25) { const nx = K.chunks[K.chunks.indexOf(cc) + 1]; words = cc.ws.map(x => `<span style="color:${t >= x.s ? '#E6EAF0' : 'rgba(230,234,240,.3)'}">${esc(x.w)}</span>`).join(''); subO = (K.chunks.indexOf(cc) ? 1 : cl((t + 0.06) / 0.12)) * (nx && nx.t0 - cc.t1 < 0.3 ? 1 : cl((cc.t1 + 0.25 - t) / 0.2)); }
    h += `<div style="position:absolute;left:32px;right:60px;top:358px;opacity:${1 - cl((t - END + 0.3) / 0.35)}"><div style="display:flex;flex-wrap:wrap;column-gap:${(K.tfs * .23).toFixed(1)}px;font-size:${K.tfs}px;font-weight:900;font-stretch:68%;line-height:.93;text-transform:uppercase">`;
    TW.forEach((w, i) => { const p = ease((t + 0.25 - i * 0.05) / 0.4); h += `<span style="opacity:${p.toFixed(3)};transform:translateY(${((1 - p) * 24).toFixed(1)}px)">${esc(w)}</span>`; });
    h += `</div><div style="display:flex;flex-wrap:wrap;column-gap:7px;margin-top:24px;font-size:27px;line-height:1.28;font-weight:600;opacity:${subO.toFixed(3)}">${words}</div></div>`;
    // Schluss
    const eo = cl((t - END) / 0.45), ey = (1 - ease((t - END) / 0.7)) * 30;
    if (eo > 0) h += `<div style="position:absolute;left:32px;right:60px;top:380px;opacity:${eo.toFixed(3)};transform:translateY(${ey.toFixed(1)}px)"><div style="font-size:${K.rank ? 104 : 84}px;font-weight:900;font-stretch:68%;text-transform:uppercase;line-height:.9">${K.rank ? `#${K.rank} von ${K.total} News` : 'Live auf newsmag.ch'}</div><div class="mo" style="font-size:14px;margin-top:22px;letter-spacing:.04em;line-height:1.6">STAND ${esc(K.stand).toUpperCase()}<br>${K.rank ? `ALLE ${K.total} LIVE AUF NEWSMAG.CH` : 'ALLE THEMEN AUF NEWSMAG.CH'}</div></div>`;
    document.getElementById('s').innerHTML = h;
  };
  window.fitTitle = () => { // Titel so gross wie möglich: höchstens 5 Zeilen, 36–52 px
    const d = document.createElement('div'); d.style.cssText = 'position:absolute;left:32px;width:448px;display:flex;flex-wrap:wrap;font-weight:900;font-stretch:68%;line-height:.93;text-transform:uppercase;visibility:hidden';
    d.innerHTML = TW.map(w => `<span>${esc(w)}</span>`).join(''); document.getElementById('s').appendChild(d);
    let fs = 52; for (; fs > 36; fs -= 2) { d.style.fontSize = fs + 'px'; d.style.columnGap = (fs * .23) + 'px'; if (d.offsetHeight <= fs * .93 * 5 + 2 && d.scrollWidth <= 450) break; }
    d.remove(); K.tfs = fs; return fs;
  };
}
function kreisCoverHtml(K) { // Titelbild 1080×1920 (Mitte 3:4 = Profilraster): Rubrikfläche, angeschnittener Kreis, Icon, Rang, Kurzzeile gross, Nebel hinter dem Titel
  const swiss = /class="ch"/.test(K.ico); // Schweizerkreuz ohne Teller (siehe kreisPageJs)
  const icon = /^<svg/.test(K.ico) ? K.ico.replace('<svg', `<svg width="${swiss ? 100 : 58}" height="${swiss ? 100 : 58}" fill="currentColor"`) : `<svg width="58" height="58" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">${K.ico}</svg>`;
  const rings = [[90, 2, .35], [135, 2, .42], [180, 2, .5], [225, 2, .58], [268, 3, .7]].map(([r, w, o]) => `<div class="ab" style="left:${400 - r}px;top:${260 - r}px;width:${2 * r}px;height:${2 * r}px;border:${w}px solid currentColor;opacity:${o}"></div>`).join('');
  const dots = [[318, 98, 20], [470, 150, 16], [250, 300, 22], [520, 330, 18], [300, 430, 14], [420, 440, 20], [205, 190, 16], [560, 230, 14]].map(([x, y, d]) => `<div class="ab" style="left:${x}px;top:${y}px;width:${d}px;height:${d}px;background:currentColor"></div>`).join('');
  const day = (String(K.stand).match(/^(\d+\.\d+\.)/) || [])[1] || '';
  return `<!doctype html><html><head><meta charset="utf-8"><style>${kcss}</style></head><body><div id="s" style="background:${K.c};color:${K.t}"><div style="position:absolute;left:0;top:120px;width:540px;height:720px;overflow:hidden">
<div class="ab" style="left:120px;top:-20px;width:560px;height:560px;border:7px solid #E6EAF0"></div>${rings}${dots}
<div class="ab" style="left:340px;top:200px;width:120px;height:120px;background:${swiss ? 'transparent' : 'currentColor'};display:flex;align-items:center;justify-content:center"><span style="color:${swiss ? K.t : K.c};display:flex">${icon}</span></div>
${K.rank ? `<div class="ab" style="left:148px;top:8px;width:108px;height:108px;background:#E6EAF0;border:9px solid #1D2533;color:#1D2533;font-weight:900;font-size:${K.rank > 9 ? 48 : 60}px;display:flex;align-items:center;justify-content:center;line-height:1">${K.rank}</div>` : ''}
<div style="position:absolute;left:0;right:0;bottom:0;height:520px;background:linear-gradient(to top,${K.c} 0%,${K.c} 42%,${K.c}00 100%);opacity:.94"></div>
<div id="kz" style="position:absolute;left:34px;right:34px;bottom:84px;font-size:84px;font-weight:900;font-stretch:68%;line-height:.9;text-transform:uppercase;text-shadow:0 0 28px ${K.c},0 0 10px ${K.c}">${esc(K.kz)}</div>
<div style="position:absolute;left:34px;right:34px;bottom:34px;display:flex;justify-content:space-between;align-items:baseline"><span style="font-size:28px;font-weight:900;font-stretch:72%;letter-spacing:.02em">NEWSMAG</span><span class="mo" style="font-size:18px;font-weight:600;letter-spacing:.06em">${esc(String(K.rub).toUpperCase())} · ${esc(day)}</span></div>
</div></div></body></html>`;
}
async function renderKreis(pg, r) {
  const K = { ...r.kreis };
  const sl = []; let t = 0;
  for (const c of r.caps) { sl.push(timed(c.text, t, t + c.dur, c.wt)); t += c.dur; }
  const V_END = t, E0 = V_END + (r.gap || 0.35), T_END = E0 + (r.end ? r.end.dur : 0) + 0.6;
  // Sprechtext in Häppchen (höchstens ~3 Zeilen), am liebsten nach Satzzeichen getrennt
  const chunks = [], MAXC = 70, len = a => a.map(y => y.w).join(' ').length;
  for (const ws of sl) {
    const cl = []; let cur = []; // Teilsätze (nach , ; : –)
    for (const x of ws) { cur.push(x); if (/[,;:–]$/.test(x.w)) { cl.push(cur); cur = []; } }
    if (cur.length) cl.push(cur);
    const parts = [];
    for (const c of cl) { if (len(c) <= MAXC) { parts.push(c); continue; } // zu langer Teilsatz: gleichmässig nach Wörtern teilen
      const n = Math.ceil(len(c) / MAXC), per = Math.ceil(c.length / n); for (let i = 0; i < c.length; i += per) parts.push(c.slice(i, i + per)); }
    let acc = [];
    for (const q of parts) { if (acc.length && len([...acc, ...q]) > MAXC) { chunks.push({ ws: acc, t0: acc[0].s }); acc = []; } acc = [...acc, ...q]; }
    if (acc.length) chunks.push({ ws: acc, t0: acc[0].s });
  }
  chunks.forEach((c, i) => { c.t1 = i + 1 < chunks.length ? Math.min(chunks[i + 1].t0, V_END) : V_END; });
  if (process.env.KDEBUG) console.log(chunks.map(c => `${c.t0.toFixed(2)}–${c.t1.toFixed(2)} ${c.ws.map(x => x.w).join(' ')}`).join('\n'));
  const sentStarts = [0.9, ...sl.slice(1).map(ws => ws[0]?.s).filter(x => x != null)];
  Object.assign(K, { chunks, pulses: sentStarts, E0: r.end ? E0 : V_END, amp: r.amp || [], ticker: K.ticker || [] });
  const dir = `${out}/${r.k}`; fs.mkdirSync(dir, { recursive: true });
  // Titelbild
  await pg.setContent(kreisCoverHtml(K)); await pg.evaluate(() => document.fonts.ready);
  await pg.evaluate(() => { const k = document.getElementById('kz'); let s = 84; while (s > 56 && (k.scrollWidth > k.offsetWidth + 2 || k.offsetHeight > s * .9 * 3 + 4)) { s -= 4; k.style.fontSize = s + 'px'; } });
  await pg.screenshot({ path: `${dir}/cover.jpg`, type: 'jpeg', quality: 90 });
  // Reel: Seite einmal laden, dann Bild für Bild zeichnen
  await pg.setContent(`<!doctype html><html><head><meta charset="utf-8"><style>${kcss}</style></head><body><div id="s"></div><script>window.K=${JSON.stringify(K).replace(/</g, '\\u003c')};(${kreisPageJs.toString()})();</script></body></html>`);
  await pg.evaluate(() => document.fonts.ready);
  await pg.evaluate(() => window.fitTitle());
  const n = Math.ceil(T_END * FPS), list = [];
  for (let i = 0; i < n; i++) {
    await pg.evaluate(tt => window.draw(tt), i / FPS);
    const name = `f${String(i).padStart(4, '0')}.jpg`; await pg.screenshot({ path: `${dir}/${name}`, type: 'jpeg', quality: 88 });
    list.push(`file '${name}'\nduration ${(1 / FPS).toFixed(5)}`);
  }
  list.push(list.at(-1).split('\n')[0]);
  fs.writeFileSync(`${dir}/list.txt`, list.join('\n') + '\n');
  return { k: r.k, v: +V_END.toFixed(3), e0: +E0.toFixed(3), T: +T_END.toFixed(3), waveY: 0, wave: K.c, nowave: true, cover: `${dir}/cover.jpg` };
}

const browser = await chromium.launch(process.env.CHROME ? { executablePath: process.env.CHROME } : {});
const pg = await browser.newPage({ viewport: { width: 1080, height: 1920 } });
const meta = [];
for (const r of R.reels) {
  if (r.kreis && !r.list) { meta.push(await renderKreis(pg, r)); continue; } // Kreis-Reel (07.12.2026)
  if (r.duo && !r.list) { meta.push(await renderDuo(pg, r, r.img && fs.existsSync(r.img) ? fs.readFileSync(r.img).toString('base64') : null)); continue; } // Duoton (21.11.2026)
  if (r.bg && fs.existsSync(r.bg)) { meta.push(await renderPoster(pg, r, fs.readFileSync(r.bg).toString('base64'))); continue; } // Plakat (Entwurf C)
  const [bg, fg, acc, cb, cf, wave, dim] = TH[r.theme] || TH.dunkel;
  const fol = false; // Einblendung «Folg @newsmag.ch» weg (19.11.2026, Cy)
  const doc = (capHtml, g) => `<!doctype html><html><head><meta charset="utf-8"><style>${css}</style></head><body style="background:${bg};color:${fg}">
    <div id="blk" style="top:${g.top}px;transform:scale(${g.s})"><span class="chip" style="background:${cb};color:${cf}">${esc(r.kicker || 'Newsmag')}</span><h1 id="ch">${headHtml(r.head, acc)}</h1></div>
    <div id="cap"${r.list ? ' class="list"' : ''} style="top:${g.capTop}px;opacity:${g.capOp}">${capHtml}</div>${g.fol ? `<div id="fol" style="top:${g.folTop}px;color:${fg}">Folg <span style="color:${acc === '#FFFFFF' ? '#FFFFFF' : '#FF00A6'}">@newsmag.ch</span></div>` : ''}</body></html>`;
  // Ereignisse: [Zeit, Wörter des Satzes, Index des gesprochenen Wortes]
  const ev = []; let t = 0;
  for (const [ci, c] of r.caps.entries()) { const ws = timed(c.text, t, t + c.dur, c.wt); ws.forEach((x, j) => ev.push([x.s, ws, j, ci])); t += c.dur; }
  const V_END = t, E0 = V_END + (r.gap || 0.35), T_END = E0 + (r.end ? r.end.dur : 0) + 0.6;
  if (r.end) { const ws = timed(r.end.text, E0, E0 + r.end.dur, r.end.w && r.end.w.map(x => E0 + x)); ws.forEach((x, j) => ev.push([x.s, ws, j, -1])); }
  ev.sort((a, b) => a[0] - b[0]);
  // Geometrie
  await pg.setContent(doc('', { top: 0, s: 1, capTop: 0, capOp: 0 })); await pg.evaluate(() => document.fonts.ready);
  const H = await pg.evaluate(() => { const h = document.getElementById('ch'); let s = 190; while ((h.scrollWidth > 912 || h.offsetHeight > 1000) && s > 80) { s -= 4; h.style.fontSize = s + 'px'; } return { fs: s, bh: document.getElementById('blk').offsetHeight }; });
  const sents = [...new Set(ev.map(e => e[1].map(x => x.w).join(' ')))];
  const lines = r.caps.map((c, i) => ({ i, text: String(c.text || '').trim() })).filter(l => l.text);
  const listAll = () => lines.map(l => `<div>${l.text.split(/\s+/).map(x => `<span${/\d/.test(x) ? ' class="n"' : ''}>${esc(x)}</span>`).join(' ')}</div>`).join('');
  const capMax = r.list
    ? await pg.evaluate(h => { const c = document.getElementById('cap'); c.className = 'list'; c.innerHTML = h; const m = c.offsetHeight; c.innerHTML = ''; c.className = ''; return m; }, listAll())
    : await pg.evaluate(ss => { const c = document.getElementById('cap'); let m = 0; for (const t of ss) { c.textContent = t; m = Math.max(m, c.offsetHeight); } c.textContent = ''; return m; }, sents);
  const folH = fol ? FOLLOW_GAP + FOLLOW_H : 0;
  const s1 = Math.max(0.35, Math.min(0.8, (BOT_SAFE - TOP_SAFE - CAP_GAP - capMax - WAVE_GAP - WAVE_H - folH) / H.bh));
  const blockH = H.bh * s1 + CAP_GAP + capMax + WAVE_GAP + WAVE_H + folH;
  const top1 = TOP_SAFE + Math.max(0, (BOT_SAFE - TOP_SAFE - blockH) / 2), top0 = TOP_SAFE + Math.max(0, (BOT_SAFE - TOP_SAFE - H.bh) / 2);
  const capTop = top1 + H.bh * s1 + CAP_GAP, waveY = Math.round(capTop + capMax + WAVE_GAP), folTop = Math.min(BOT_SAFE - FOLLOW_H, waveY + WAVE_H + FOLLOW_GAP);
  const geo = (p, f = false) => ({ top: top0 + (top1 - top0) * ease(p), s: 1 + (s1 - 1) * ease(p), capTop, capOp: Math.max(0, (p - .6) / .4), fol: f, folTop });
  const now = acc === '#FFFFFF' ? '#FFFFFF' : '#FF00A6';
  const capOne = (ws, j) => ws.map((x, q) => `<span style="color:${q === j ? now : q < j ? fg : fg + dim}"${/\d/.test(x.w) ? ' class="n"' : ''}>${esc(x.w)}</span>`).join(' ');
  // Liste: vor dem gesprochenen Satz voll, danach gedämpft; während des Endsatzes (ci −1) alles voll; vor dem ersten Satz alles gedämpft
  const capList = (ws, j, ci) => lines.map(l => l.i === ci ? `<div>${capOne(ws, j)}</div>`
    : `<div style="color:${ci === -1 || (ci != null && l.i < ci) ? fg : fg + dim}">${l.text.split(/\s+/).map(x => `<span${/\d/.test(x) ? ' class="n"' : ''}>${esc(x)}</span>`).join(' ')}</div>`).join('');
  const capHtml = (ws, j, ci) => r.list ? capList(ws, j, ci) : capOne(ws, j);
  // Bilder: Titelbild stehen lassen, gleiten (je Bild), danach ein Bild pro Wort
  const frames = [[0, null, HOLD]];
  const nG = Math.round(GLIDE * FPS);
  const at = tt => ev.filter(x => x[0] <= tt).at(-1);
  for (let i = 1; i <= nG; i++) { const e = at(HOLD + i / FPS); frames.push([i / nG, e ? [e[1], e[2], e[3]] : null, 1 / FPS]); }
  const t1 = HOLD + GLIDE + 1 / FPS, first = at(t1);
  const seq = [...(first ? [[t1, first[1], first[2], first[3]]] : []), ...ev.filter(x => x[0] > t1)];
  if (r.list && !first) frames.push([1, null, (seq.length ? seq[0][0] : T_END) - t1]); // Liste schon zeigen, bevor der erste Satz läuft
  for (let i = 0; i < seq.length; i++) frames.push([1, [seq[i][1], seq[i][2], seq[i][3]], (i + 1 < seq.length ? seq[i + 1][0] : T_END) - seq[i][0]]);
  const dir = `${out}/${r.k}`; fs.mkdirSync(dir, { recursive: true });
  const list = [];
  for (const [i, [p, w, dur]] of frames.entries()) {
    await pg.setContent(doc(w ? capHtml(w[0], w[1], w[2]) : r.list ? capList([], -1, null) : '', geo(p, fol && w && w[2] === -1))); await pg.evaluate(() => document.fonts.ready);
    await pg.evaluate(fs => { document.getElementById('ch').style.fontSize = fs + 'px'; }, H.fs);
    const name = `f${String(i).padStart(3, '0')}.png`; await pg.screenshot({ path: `${dir}/${name}` });
    list.push(`file '${name}'\nduration ${Math.max(dur, 0.02).toFixed(3)}`);
  }
  list.push(list.at(-1).split('\n')[0]); // ffmpeg concat: letztes Bild doppelt
  fs.writeFileSync(`${dir}/list.txt`, list.join('\n') + '\n');
  meta.push({ k: r.k, v: +V_END.toFixed(3), e0: +E0.toFixed(3), T: +T_END.toFixed(3), waveY, wave });
}
fs.writeFileSync(`${out}/meta.json`, JSON.stringify(meta));
await browser.close();
console.log(R.reels.length, 'Reels');
