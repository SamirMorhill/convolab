"use strict";
const ICON_PLAY = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M7 4.5v15l12-7.5z" fill="currentColor"/></svg>', ICON_PAUSE = '<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M8 5v14M16 5v14" stroke-width="3.4"/></svg>';

/* =====================================================================
 *  NÚCLEO DE TELECOMUNICACIONES  (sin dependencias del DOM)
 * ===================================================================== */
// @CORE_START
const TERMINATED = true;           // el mensaje siempre lleva flushing → traceback desde el estado 00
const K = 3;                       // longitud de restricción
const G1 = [1, 1, 1];              // g1 = 1 + x + x²   → O1 = u ⊕ S1 ⊕ S2
const G2 = [1, 0, 1];              // g2 = 1 + x²       → O2 = u ⊕ S2
const NSTATES = 1 << (K - 1);      // 2^(K-1) = 4 estados

/* Convención de estado: s = (S1<<1)|S2, con S1 = bit MÁS RECIENTE.
 * Registro completo en el instante t: [u, S1, S2]. */
const stateLabel = s => ((s >> 1) & 1) + '' + (s & 1);

/** Transición del codificador: devuelve salida (o1,o2) y estado siguiente. */
function transition(state, u) {
  const reg = [u, (state >> 1) & 1, state & 1];
  const dot = g => reg.reduce((acc, b, i) => acc ^ (b & g[i]), 0);  // suma módulo-2
  return { o1: dot(G1), o2: dot(G2), next: (u << 1) | (state >> 1) };
}

/** Codifica `bits` agregando K-1 ceros de flushing para volver al estado 00. */
function encode(bits) {
  const input = bits.concat(new Array(K - 1).fill(0));
  let state = 0;
  const steps = [], out = [];
  input.forEach((u, i) => {
    const tr = transition(state, u);
    steps.push({ t: i + 1, u, from: state, to: tr.next, o1: tr.o1, o2: tr.o2, flush: i >= bits.length });
    out.push(tr.o1, tr.o2);
    state = tr.next;
  });
  return { steps, out };
}

const hamming = (a, b) => (a[0] ^ b[0]) + (a[1] ^ b[1]);

/** Decodificador de Viterbi con decisión dura.
 *  rx: arreglo plano de bits recibidos (longitud 2·T).
 *  Devuelve métricas por instante, candidatos ACS, supervivientes, camino óptimo y bits. */
function viterbi(rx) {
  const T = rx.length / 2;
  const INF = Infinity;
  // pm[t][s] = métrica acumulada del mejor camino que llega al estado s en el instante t
  const pm = [Array.from({ length: NSTATES }, (_, s) => (s === 0 ? 0 : INF))]; // arranca en 00
  const surv = [null];      // surv[t][ns] = {from,u} camino superviviente
  const cands = [null];     // cands[t][ns] = [{from,u,exp,branch,total}, ...] para visualizar ACS

  for (let t = 1; t <= T; t++) {
    const r = [rx[2 * (t - 1)], rx[2 * (t - 1) + 1]];      // par recibido en este intervalo
    const prev = pm[t - 1];
    const cur = new Array(NSTATES).fill(INF);
    const sv = new Array(NSTATES).fill(null);
    const cd = Array.from({ length: NSTATES }, () => []);

    // 1) BRANCH METRIC + ADD: se recorren las 8 transiciones posibles (4 estados × 2 entradas)
    for (let s = 0; s < NSTATES; s++) {
      for (let u = 0; u < 2; u++) {
        const tr = transition(s, u);
        const branch = hamming([tr.o1, tr.o2], r);          // distancia de Hamming rama
        const total = prev[s] + branch;                     // ADD: métrica previa + rama
        cd[tr.next].push({ from: s, u, exp: [tr.o1, tr.o2], branch, total, sel: false });
      }
    }
    // 2) COMPARE + SELECT: a cada estado llegan exactamente 2 caminos; sobrevive el de menor métrica.
    //    Si empatan, se conserva el primero (menor estado previo) → resultado determinista.
    for (let ns = 0; ns < NSTATES; ns++) {
      const [a, b] = cd[ns];
      const win = (b.total < a.total) ? b : a;               // COMPARE
      win.sel = true;                                        // SELECT
      cur[ns] = win.total;
      sv[ns] = { from: win.from, u: win.u };                 // guardamos el superviviente
    }
    pm.push(cur); surv.push(sv); cands.push(cd);
  }

  // 3) TRACEBACK: retrocedemos siguiendo los supervivientes desde el estado final.
  //    Con flushing (K-1 ceros) el codificador SIEMPRE termina en 00, así que el estado final
  //    válido es 00 (enrejado terminado). Si partiéramos del estado de menor métrica global,
  //    un error en los últimos bits podría hacer ganar a un estado ≠ 00 y fallar con solo 1-2 errores.
  //    Para uso sin flushing, TERMINATED=false parte del estado de menor métrica final.
  let best = 0;
  if (!TERMINATED) for (let s = 1; s < NSTATES; s++) if (pm[T][s] < pm[T][best]) best = s;
  const path = new Array(T + 1), bitsRev = [];
  path[T] = best;
  for (let t = T; t >= 1; t--) {
    const sv = surv[t][path[t]];
    bitsRev.push(sv.u);                                      // bit de entrada de esa transición
    path[t - 1] = sv.from;                                   // estado anterior en el camino óptimo
  }
  const allBits = bitsRev.reverse();                         // incluye los K-1 bits de flush
  return { T, pm, surv, cands, path, finalState: best, finalMetric: pm[T][best],
           bits: allBits.slice(0, T - (K - 1)) };            // descartamos los ceros de flushing
}
// @CORE_END

/* =====================================================================
 *  UTILIDADES UI
 * ===================================================================== */
const $ = id => document.getElementById(id);
const toBits = str => str.split('').map(Number);
const bitStr = arr => arr.join('');

function bitEl(v, cls = '') {
  const d = document.createElement('div');
  d.className = 'bit ' + (v ? 'one ' : '') + cls;
  d.textContent = v;
  return d;
}
/** Dibuja una lista plana de bits agrupados en pares. opts.click(i) vuelve cada bit clickeable. */
function renderPairs(container, bits, opts = {}) {
  container.innerHTML = '';
  const pairs = bits.length / 2;
  for (let p = 0; p < pairs; p++) {
    const wrap = document.createElement('div');
    wrap.className = 'pair' + (p >= pairs - (K - 1) && opts.flushMark ? ' flush' : '');
    const box = document.createElement('div'); box.className = 'bits';
    for (let k = 0; k < 2; k++) {
      const i = 2 * p + k;
      const cls = (opts.cls && opts.cls(i)) || '';
      const el = bitEl(bits[i], cls + (opts.click ? ' click' : ''));
      if (opts.click) { el.tabIndex = 0; el.setAttribute('role', 'button'); el.setAttribute('aria-label', 'bit ' + (i + 1));
        el.onclick = () => opts.click(i);
        el.onkeydown = e => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); opts.click(i); } }; }
      box.appendChild(el);
    }
    const lbl = document.createElement('div'); lbl.className = 'lbl'; lbl.textContent = 't=' + (p + 1);
    wrap.append(box, lbl); container.appendChild(wrap);
  }
}
function renderSimple(container, bits, clsFn) {
  container.innerHTML = '';
  bits.forEach((b, i) => container.appendChild(bitEl(b, clsFn ? clsFn(i) : '')));
}

/* =====================================================================
 *  ESTADO DEL LABORATORIO
 * ===================================================================== */
const lab = { msg: [], enc: null, tx: [], flips: new Set(), rx: [], vit: null,
              encStep: 0, vStep: 0, timers: {} };

function setLocked(n, locked) { $('card' + n).classList.toggle('locked', locked); }
function lockFrom(n) { for (let i = n; i <= 5; i++) setLocked(i, true); }
function stopTimer(k) { if (lab.timers[k]) { clearInterval(lab.timers[k]); lab.timers[k] = null; } }
function scrollTo(n) { $('card' + n).scrollIntoView({ behavior: 'smooth', block: 'start' }); }

/* ---------- 1 · INGRESO (bits o texto) ---------- */
const MAX_BITS = 32;                                   // límite del mensaje (4 caracteres ASCII)
const WORDS = ['Hi', 'OK', 'Sol', 'FEC', 'Hola', 'Ola'];
let inputMode = 'bits';                                // 'bits' | 'text'
const byteBits = b => b.toString(2).padStart(8, '0');
const textBytes = str => Array.from(new TextEncoder().encode(str));            // UTF-8
const textToBits = str => textBytes(str).flatMap(b => byteBits(b).split('').map(Number));

/** Devuelve el arreglo de bits del mensaje según el modo elegido, o null si no es válido. */
function getMsgBits() {
  if (inputMode === 'bits') {
    const v = $('msgInput').value.trim();
    return /^[01]{1,32}$/.test(v) ? toBits(v) : null;
  }
  const t = $('textInput').value;
  if (!t) return null;
  const bits = textToBits(t);
  return bits.length <= MAX_BITS ? bits : null;
}
function renderTextPreview() {
  const box = $('textPreview'); box.innerHTML = '';
  const t = $('textInput').value;
  for (const ch of t) {                                // for..of recorre carácter por carácter
    const bytes = textBytes(ch);
    const card = document.createElement('div'); card.className = 'char-card';
    const a = document.createElement('div'); a.className = 'ch'; a.textContent = ch === ' ' ? '␣' : ch;
    const b = document.createElement('div'); b.className = 'by'; b.textContent = bytes.map(byteBits).join(' ');
    const c = document.createElement('div'); c.className = 'cd';
    c.textContent = bytes.length > 1 ? 'UTF-8 · ' + bytes.length + ' bytes' : 'ASCII ' + bytes[0];
    card.append(a, b, c); box.appendChild(card);
  }
  const n = textBytes(t).length;
  $('textCount').textContent = n * 8 + ' / ' + MAX_BITS + ' bits (' + n + ' de 4 bytes)';
}
function setInputMode(m) {
  inputMode = m; encCancel(); lockFrom(2);
  $('bitsBlock').classList.toggle('d-none', m !== 'bits');
  $('textBlock').classList.toggle('d-none', m !== 'text');
  $('textPreviewWrap').classList.toggle('d-none', m !== 'text');
  if (m === 'text') renderTextPreview();
}
document.querySelectorAll('input[name=inMode]').forEach(r => r.addEventListener('change', e => setInputMode(e.target.value)));
$('msgInput').addEventListener('input', e => {
  e.target.value = e.target.value.replace(/[^01]/g, '');
  e.target.classList.toggle('is-invalid', !getMsgBits() && e.target.value.length > 0);
  encCancel(); lockFrom(2);                            // cambiar el mensaje invalida lo que sigue
});
$('textInput').addEventListener('input', e => {
  let v = e.target.value;
  while (textBytes(v).length > 4) v = Array.from(v).slice(0, -1).join('');   // máx. 4 bytes
  e.target.value = v; e.target.classList.remove('is-invalid');
  renderTextPreview(); encCancel(); lockFrom(2);
});
$('btnRandomMsg').onclick = () => {
  if (inputMode === 'bits') {
    const n = 4 + Math.floor(Math.random() * 5);
    $('msgInput').value = Array.from({ length: n }, () => Math.random() < .5 ? 1 : 0).join('');
    $('msgInput').classList.remove('is-invalid');
  } else {
    $('textInput').value = WORDS[Math.floor(Math.random() * WORDS.length)];
    $('textInput').classList.remove('is-invalid'); renderTextPreview();
  }
  encCancel(); lockFrom(2);
};
$('btnEncode').onclick = () => {
  const bits = getMsgBits();
  if (!bits) { $(inputMode === 'bits' ? 'msgInput' : 'textInput').classList.add('is-invalid'); return; }
  lab.msg = bits;
  lab.textMode = inputMode === 'text';                  // se recuerda para mostrar el texto decodificado al final
  lab.enc = encode(lab.msg);
  lab.tx = lab.enc.out.slice();
  lab.flips = new Set(); lab.rx = lab.tx.slice(); lab.vit = null;
  encCancel(); lockFrom(3);
  renderEncoder(); setLocked(2, false); scrollTo(2);
};

/* ---------- 2 · CODIFICADOR (animación por fases) ---------- */
// Cada paso se anima en 3 fases: ① entra el bit, ② se calculan las salidas (XOR), ③ se desplazan los registros.
const PHASE_MS = { slow: 1600, normal: 1000, fast: 500 };
const phaseMs = () => PHASE_MS[$('encSpeed').value] || PHASE_MS.normal;
const sleep = ms => new Promise(r => setTimeout(r, ms));
const vspan = b => `<span class="v${b}">${b}</span>`;
Object.assign(lab, { encRun: 0, encBusy: false, encPlaying: false });

/** Cancela cualquier animación en curso (las async comprueban lab.encRun). */
function encCancel() {
  lab.encRun++; lab.encBusy = false; lab.encPlaying = false;
  $('encPlay').textContent = 'Animar todo';
}
function renderEncoder() {
  const steps = lab.enc.steps, tb = $('encTable');
  tb.innerHTML = '<thead class="table-light"><tr><th>t</th><th>u</th><th>S₁S₂ antes</th><th>O₁O₂</th><th>S₁S₂ después</th></tr></thead>';
  const body = document.createElement('tbody');
  steps.forEach((s, i) => {
    const tr = document.createElement('tr'); tr.id = 'er' + i;
    tr.innerHTML = `<td>${s.t}</td><td>${s.u}${s.flush ? ' <small class="text-muted">(flush)</small>' : ''}</td><td>${stateLabel(s.from)}</td><td><b>${s.o1}${s.o2}</b></td><td>${stateLabel(s.to)}</td>`;
    body.appendChild(tr);
  });
  tb.appendChild(body);
  renderPairs($('encodedPreview'), lab.enc.out, { flushMark: true });
  lab.encInput = lab.msg.concat(new Array(K - 1).fill(0));
  drawEncStatic(0);
}
/** Flujos de bits sobre el diagrama: cur = índice del bit de entrada en proceso; outPairs = pares ya emitidos. */
function setStreams(cur, outPairs) {
  const inBox = $('encInStream'); inBox.innerHTML = '';
  lab.encInput.forEach((b, i) =>
    inBox.appendChild(bitEl(b, 'sm' + (i >= lab.msg.length ? ' flushbit' : '') + (i < cur ? ' done' : '') + (i === cur ? ' cur' : ''))));
  const out = $('encOutStream'); out.innerHTML = '';
  if (!outPairs) { out.innerHTML = '<span class="tip">(todavía no se envió nada)</span>'; return; }
  for (let p = 0; p < outPairs; p++) {
    const g = document.createElement('div'); g.className = 'outpair';
    g.append(bitEl(lab.enc.out[2 * p], 'sm' + (p === outPairs - 1 ? ' fixed' : '')),
             bitEl(lab.enc.out[2 * p + 1], 'sm' + (p === outPairs - 1 ? ' fixed' : '')));
    out.appendChild(g);
  }
}
function setBox(id, val) {
  const g = $(id);
  g.classList.toggle('one', val === 1);
  g.querySelector('text').textContent = (val === null || val === undefined) ? '–' : val;
}
function pop(id) { const g = $(id); g.classList.remove('pop'); void g.getBoundingClientRect(); g.classList.add('pop'); }
function clearEncFx() {
  document.querySelectorAll('.enc-svg .wire').forEach(w => w.classList.remove('act'));
  document.querySelectorAll('.enc-svg .box').forEach(b => b.classList.remove('hot'));
  ['xr1', 'xr2'].forEach(id => $(id).classList.remove('hot'));
  for (let i = 1; i <= 5; i++) $('bd' + i).style.opacity = 0;
  ['tokA', 'tokB'].forEach(id => { $(id).style.opacity = 0; });
}
/** Panel explicativo (apto para cualquier usuario). active: 0 = todo atenuado, 1..3 = fase resaltada, 4 = todo visible. */
function encInfoHtml(n, active, stateNow) {
  if (n === 0) return '<div class="enc-line show"><span class="n">i</span><div><b>Estado inicial: 00.</b> Los dos registros (S₁ y S₂) empiezan en 0. Presioná <b>«Paso →»</b> para ver cómo entra el primer bit o <b>«Animar todo»</b> para verlo completo.</div></div>';
  const st = lab.enc.steps[n - 1], N = lab.enc.steps.length;
  const s1 = (st.from >> 1) & 1, s2 = st.from & 1;
  const c = k => 'enc-line ' + (active === 4 || k < active ? 'show' : '') + (active === k ? ' on' : '');
  let h = `<div class="d-flex justify-content-between align-items-center mb-2"><b>Paso ${n} de ${N}</b><span>Estado actual: <span class="f">${stateLabel(stateNow)}</span></span></div>`;
  h += `<div class="${c(1)}"><span class="n">1</span><div><b>Entra el bit</b> ${vspan(st.u)}${st.flush ? ' <span class="badge text-bg-secondary">relleno (flush)</span>' : ''}<br><small>Los registros recuerdan los 2 bits anteriores: S₁ = ${vspan(s1)} y S₂ = ${vspan(s2)}.</small></div></div>`;
  h += `<div class="${c(2)}"><span class="n">2</span><div><b>Se calculan las 2 salidas con XOR</b> <small class="text-muted">(suma sin acarreo: 0⊕0=0 · 0⊕1=1 · 1⊕1=0)</small>
        <div class="mt-1">O₁ = u ⊕ S₁ ⊕ S₂ = ${vspan(st.u)} ⊕ ${vspan(s1)} ⊕ ${vspan(s2)} = <b class="v${st.o1}">${st.o1}</b></div>
        <div>O₂ = u ⊕ S₂ = ${vspan(st.u)} ⊕ ${vspan(s2)} = <b class="v${st.o2}">${st.o2}</b></div>
        <div class="mt-1">Se envían al canal: <span class="f">${st.o1}${st.o2}</span></div></div></div>`;
  h += `<div class="${c(3)}"><span class="n">3</span><div><b>Se desplazan los registros</b><br><small>S₂ ← S₁ (${s1}) &nbsp;·&nbsp; S₁ ← u (${st.u})</small>
        <div>Estado: <span class="f">${stateLabel(st.from)}</span> → <span class="f">${stateLabel(st.to)}</span></div></div></div>`;
  if (active === 4 && n === N) h += `<div class="enc-line show"><span class="n">OK</span><div><b>¡Codificación completa!</b> ${lab.msg.length} bits de mensaje + ${K - 1} de relleno → <b>${lab.enc.out.length}</b> bits de salida.</div></div>`;
  return h;
}
function markTableRow(n) {
  lab.enc.steps.forEach((_, i) => $('er' + i).classList.toggle('cur', i === n - 1));
  const row = $('er' + (n - 1)), w = $('encTableWrap');
  if (row) w.scrollTop = Math.max(0, row.offsetTop - w.clientHeight / 2);
  else w.scrollTop = 0;
}
/** Estado estático DESPUÉS del paso n (n=0: reposo). */
function drawEncStatic(n) {
  lab.encStep = n;
  const st = n ? lab.enc.steps[n - 1] : null;
  clearEncFx();
  setBox('bU', st ? st.u : null);
  setBox('bS1', st ? (st.to >> 1) & 1 : 0); setBox('bS2', st ? st.to & 1 : 0);
  setBox('bO1', st ? st.o1 : null); setBox('bO2', st ? st.o2 : null);
  setStreams(n - 1, n);
  markTableRow(n);
  $('encInfo').innerHTML = encInfoHtml(n, 4, st ? st.to : 0);
}
function moveTok(id, val, from, to, ms) {
  const g = $(id);
  g.querySelector('text').textContent = val;
  g.style.transition = 'none'; g.style.opacity = 1;
  g.style.transform = `translate(${from[0]}px,${from[1]}px)`;
  void g.getBoundingClientRect();                       // fuerza reflow para que la transición arranque
  g.style.transition = `transform ${ms}ms ease-in-out`;
  g.style.transform = `translate(${to[0]}px,${to[1]}px)`;
}
/** Anima el paso n (1-based). Devuelve false si fue cancelado. */
async function animateStep(n) {
  const id = lab.encRun, alive = () => id === lab.encRun;
  const d = phaseMs(), st = lab.enc.steps[n - 1];
  const ps1 = (st.from >> 1) & 1, ps2 = st.from & 1;
  lab.encBusy = true; lab.encStep = n;

  // Estado "antes" del paso: registros previos, sin entrada ni salida nuevas.
  clearEncFx();
  setBox('bU', null); setBox('bS1', ps1); setBox('bS2', ps2); setBox('bO1', null); setBox('bO2', null);
  setStreams(n - 1, n - 1); markTableRow(n);
  $('encInfo').innerHTML = encInfoHtml(n, 0, st.from);
  await sleep(d * 0.25); if (!alive()) return false;

  // ① Entra el bit
  setBox('bU', st.u); $('bU').classList.add('hot'); pop('bU');
  $('encInfo').innerHTML = encInfoHtml(n, 1, st.from);
  await sleep(d); if (!alive()) return false;

  // ② Cálculo de las salidas con XOR: se iluminan los cables que participan y los valores que viajan por ellos
  document.querySelectorAll('.enc-svg .wt .wire, .enc-svg .wb .wire').forEach(w => w.classList.add('act'));
  [['bd1', st.u], ['bd2', ps1], ['bd3', ps2], ['bd4', st.u], ['bd5', ps2]].forEach(([bid, v]) => {
    const b = $(bid); b.querySelector('text').textContent = v; b.classList.toggle('one', v === 1); b.style.opacity = 1;
  });
  ['xr1', 'xr2', 'bS1', 'bS2'].forEach(x => $(x).classList.add('hot'));
  $('encInfo').innerHTML = encInfoHtml(n, 2, st.from);
  await sleep(d * 0.7); if (!alive()) return false;
  setBox('bO1', st.o1); setBox('bO2', st.o2); pop('bO1'); pop('bO2');
  setStreams(n - 1, n);                                 // aparece el nuevo par en la salida
  await sleep(d * 0.6); if (!alive()) return false;

  // ③ Desplazamiento: S₁→S₂ y u→S₁ (fichas animadas)
  clearEncFx();
  $('bS1').querySelector('text').textContent = ''; $('bS2').querySelector('text').textContent = '';
  $('bS1').classList.remove('one'); $('bS2').classList.remove('one');
  moveTok('tokA', ps1, [180, 130], [300, 130], d * 0.6);
  moveTok('tokB', st.u, [50, 130], [180, 130], d * 0.6);
  $('encInfo').innerHTML = encInfoHtml(n, 3, st.from);
  await sleep(d * 0.65); if (!alive()) return false;
  $('tokA').style.opacity = 0; $('tokB').style.opacity = 0;
  setBox('bS1', (st.to >> 1) & 1); setBox('bS2', st.to & 1);
  ['bS1', 'bS2'].forEach(x => { $(x).classList.add('hot'); pop(x); });
  $('encInfo').innerHTML = encInfoHtml(n, 3, st.to);
  await sleep(d * 0.6); if (!alive()) return false;

  drawEncStatic(n);
  lab.encBusy = false;
  return true;
}
$('encNext').onclick = () => {
  if (lab.encBusy) { const n = lab.encStep; encCancel(); drawEncStatic(n); return; }   // 2.º clic: termina el paso al instante
  if (lab.encStep >= lab.enc.steps.length) return;
  encCancel(); animateStep(lab.encStep + 1);
};
$('encPrev').onclick = () => { const n = Math.max(0, lab.encStep - 1); encCancel(); drawEncStatic(n); };
$('encReset').onclick = () => { encCancel(); drawEncStatic(0); };
$('encPlay').onclick = async () => {
  if (lab.encPlaying) { const n = lab.encStep; encCancel(); drawEncStatic(n); return; }   // pausa
  encCancel();
  if (lab.encStep >= lab.enc.steps.length) drawEncStatic(0);
  const id = lab.encRun;
  lab.encPlaying = true; $('encPlay').textContent = 'Pausar';
  while (id === lab.encRun && lab.encStep < lab.enc.steps.length) {
    if (!(await animateStep(lab.encStep + 1))) break;
    await sleep(phaseMs() * 0.3);
  }
  if (id === lab.encRun) { lab.encPlaying = false; $('encPlay').textContent = 'Animar todo'; }
};
$('btnToChannel').onclick = () => { encCancel(); renderChannel(); setLocked(3, false); lockFrom(4); scrollTo(3); };

/* ---------- 3 · CANAL ---------- */
function applyFlips() {
  lab.rx = lab.tx.map((b, i) => lab.flips.has(i) ? b ^ 1 : b);
}
function renderChannel() {
  applyFlips();
  renderPairs($('txRow'), lab.tx, { flushMark: true });
  renderPairs($('rxRow'), lab.rx, {
    flushMark: true,
    cls: i => lab.flips.has(i) ? 'flipped' : '',
    click: i => { lab.flips.has(i) ? lab.flips.delete(i) : lab.flips.add(i); lockFrom(4); renderChannel(); }
  });
  const n = lab.flips.size;
  $('errCount').textContent = n + (n === 1 ? ' error inyectado' : ' errores inyectados');
  $('errCount').className = 'badge ' + (n ? 'text-bg-danger' : 'text-bg-success');
}
$('pErr').oninput = e => { $('pVal').textContent = e.target.value; };
$('btnNoise').onclick = () => {
  const p = +$('pErr').value / 100;
  lab.flips = new Set();
  lab.tx.forEach((_, i) => { if (Math.random() < p) lab.flips.add(i); });   // BSC: cada bit se invierte con prob. p
  lockFrom(4); renderChannel();
};
function injectN(n, burst) {
  lab.flips = new Set();
  const L = lab.tx.length;
  if (burst) { const s = Math.floor(Math.random() * (L - n + 1)); for (let k = 0; k < n; k++) lab.flips.add(s + k); }
  else while (lab.flips.size < Math.min(n, L)) lab.flips.add(Math.floor(Math.random() * L));
  lockFrom(4); renderChannel();
}
$('btn1err').onclick = () => injectN(1);
$('btn2err').onclick = () => injectN(2);
$('btn3err').onclick = () => injectN(3, true);
$('btnClean').onclick = () => { lab.flips = new Set(); lockFrom(4); renderChannel(); };
$('btnDecode').onclick = () => {
  lab.vit = viterbi(lab.rx);
  lab.vStep = 0; stopTimer('vit');
  setLocked(4, false); setLocked(5, true);
  showVStep(0); scrollTo(4);
};

/* ---------- 4 · VITERBI (enrejado SVG) ---------- */
const SVGNS = 'http://www.w3.org/2000/svg';
function svg(tag, attrs, parent) {
  const e = document.createElementNS(SVGNS, tag);
  for (const k in attrs) e.setAttribute(k, attrs[k]);
  if (parent) parent.appendChild(e);
  return e;
}
const TCOL = 92, TROW = 62, TX0 = 60, TY0 = 40;
const nx = t => TX0 + t * TCOL;
const ny = s => TY0 + s * TROW;       // orden vertical: 00, 01, 10, 11

function drawTrellis(step, showPath) {
  const v = lab.vit, T = v.T;
  const W = TX0 * 2 + T * TCOL, H = TY0 * 2 + (NSTATES - 1) * TROW + 18;
  const root = svg('svg', { viewBox: `0 0 ${W} ${H}`, width: W, height: H, role: 'img', 'aria-label': 'Diagrama de enrejado de Viterbi' });
  // cabecera: t=k en cada columna y, ENTRE columnas, el par recibido (RX) de ese intervalo, en rojo
  for (let t = 0; t <= T; t++) {
    const tx = svg('text', { x: nx(t), y: 16, class: 't-edge-lbl', 'font-size': 12, 'font-weight': 700, fill: '#5b6b7b' }, root);
    tx.textContent = 't=' + t;
    if (t >= 1) {
      const r = svg('text', { x: (nx(t - 1) + nx(t)) / 2, y: 16, class: 't-edge-lbl', 'font-size': 15, 'font-weight': 700, fill: t <= step ? '#dc3545' : '#e9a9b0' }, root);
      r.textContent = lab.rx[2 * (t - 1)] + '' + lab.rx[2 * (t - 1) + 1];
    }
  }
  for (let s = 0; s < NSTATES; s++) {
    const l = svg('text', { x: 14, y: ny(s) + 4, class: 't-edge-lbl', 'font-size': 13, 'font-weight': 700, fill: '#0f2a43' }, root);
    l.textContent = stateLabel(s);
  }
  const onPath = (t, from, to) => showPath && v.path[t - 1] === from && v.path[t] === to;
  // aristas (de más tenues a más marcadas para que las importantes queden arriba)
  const layers = { dead: [], disc: [], surv: [], path: [] };
  for (let t = 1; t <= Math.min(step, T); t++) {
    v.cands[t].forEach((list, ns) => list.forEach(c => {
      const reachable = isFinite(v.pm[t - 1][c.from]);
      const kind = !reachable ? 'dead' : onPath(t, c.from, ns) && c.sel ? 'path' : c.sel ? 'surv' : 'disc';
      layers[kind].push({ t, c, ns });
    }));
  }
  ['dead', 'disc', 'surv', 'path'].forEach(kind => layers[kind].forEach(({ t, c, ns }) => {
    const x1 = nx(t - 1), y1 = ny(c.from), x2 = nx(t), y2 = ny(ns);
    const style = { dead: ['#e3e8ee', 1.2, ''], disc: ['#dc3545', 1.4, '5 4'], surv: ['#0d6efd', 2.4, ''], path: ['#198754', 4, ''] }[kind];
    const dash = c.u === 1 && kind !== 'disc' ? (kind === 'path' ? '2 5' : '2 4') : style[2];
    const ln = svg('line', { x1, y1, x2, y2, stroke: style[0], 'stroke-width': style[1], 'stroke-dasharray': dash, 'stroke-linecap': 'round', opacity: kind === 'disc' ? .65 : 1 }, root);
    const ti = svg('title', {}, ln);
    ti.textContent = `${stateLabel(c.from)} →(u=${c.u}) ${stateLabel(ns)} | esperado ${c.exp.join('')} | rama=${c.branch} | total=${c.total === Infinity ? '∞' : c.total}`;
    if (kind !== 'dead') {
      const k = .3, lx = x1 + (x2 - x1) * k, ly = y1 + (y2 - y1) * k - 3;
      const lbl = svg('text', { x: lx, y: ly, class: 't-edge-lbl', fill: kind === 'disc' ? '#c0505c' : kind === 'path' ? '#0f6b3d' : '#0a58ca' }, root);
      lbl.textContent = c.exp.join('');
    }
  }));
  // nodos
  const pathSet = new Set(); if (showPath) v.path.forEach((s, t) => pathSet.add(t + ':' + s));
  for (let t = 0; t <= T; t++) for (let s = 0; s < NSTATES; s++) {
    const reach = t <= step && isFinite(v.pm[t][s]);
    const ghost = t > step;
    const cls = 't-node' + (reach ? '' : ' dead') + (pathSet.has(t + ':' + s) && t <= step ? ' onpath' : '');
    svg('circle', { cx: nx(t), cy: ny(s), r: 15, class: cls, opacity: ghost ? .35 : 1 }, root);
    if (reach) { const m = svg('text', { x: nx(t), y: ny(s), class: 't-met' }, root); m.textContent = v.pm[t][s]; }
  }
  $('trellis').innerHTML = ''; $('trellis').appendChild(root);
}

function showVStep(n, showPath) {
  const v = lab.vit;
  lab.vStep = Math.max(0, Math.min(v.T, n));
  const done = lab.vStep === v.T;
  const pathOn = !!showPath && done;
  drawTrellis(lab.vStep, pathOn);
  $('acsT').textContent = lab.vStep ? lab.vStep : '–';
  renderAcs();
  $('vInfo').textContent = lab.vStep === 0
    ? 'Inicio: solo el estado 00 es alcanzable (métrica 0).'
    : done ? (pathOn ? `Traceback desde el estado ${stateLabel(v.finalState)} (métrica ${v.finalMetric}).` : 'Último paso: falta el traceback.')
           : `Paso ${lab.vStep} de ${v.T}`;
  if (pathOn) { renderResult(); setLocked(5, false); }
  else if (!done) setLocked(5, true);
  if (done && !pathOn) { // al llegar al final avanzamos automáticamente al traceback tras un instante
    clearTimeout(lab.tbTimer); lab.tbTimer = setTimeout(() => { if (lab.vStep === v.T && lab.vit === v) showVStep(v.T, true); }, 900);
  }
}
function renderAcs() {
  const v = lab.vit, t = lab.vStep, tb = $('acsTable');
  if (!t) { tb.innerHTML = '<tbody><tr><td class="text-muted">Avanzá un paso para ver Add-Compare-Select.</td></tr></tbody>'; return; }
  const r = lab.rx.slice(2 * (t - 1), 2 * t).join('');
  let h = `<thead class="table-light"><tr><th>Estado destino</th><th>Camino</th><th>Esperado</th><th>Recibido ${r}<br><small>rama (Hamming)</small></th><th>Add: previa+rama</th><th>Select</th></tr></thead><tbody>`;
  v.cands[t].forEach((list, ns) => list.forEach((c, i) => {
    const prevTxt = isFinite(v.pm[t - 1][c.from]) ? v.pm[t - 1][c.from] : '∞';
    h += `<tr class="${c.sel ? 'win' : 'lose'}">` + (i === 0 ? `<td rowspan="2"><b>${stateLabel(ns)}</b></td>` : '') +
      `<td>${stateLabel(c.from)} →(u=${c.u})</td><td>${c.exp.join('')}</td><td>${c.branch}</td>` +
      `<td>${prevTxt} + ${c.branch} = <b>${isFinite(c.total) ? c.total : '∞'}</b></td><td>${c.sel ? 'superviviente' : 'descartado'}</td></tr>`;
  }));
  tb.innerHTML = h + '</tbody>';
}
$('vNext').onclick = () => { stopTimer('vit'); showVStep(lab.vStep + 1); };
$('vPrev').onclick = () => { clearTimeout(lab.tbTimer); stopTimer('vit'); showVStep(lab.vStep - 1); };
$('vReset').onclick = () => { clearTimeout(lab.tbTimer); stopTimer('vit'); showVStep(0); };
$('vAll').onclick = () => { clearTimeout(lab.tbTimer); stopTimer('vit'); showVStep(lab.vit.T, true); scrollTo(5); };
$('vPlay').onclick = () => {
  clearTimeout(lab.tbTimer); stopTimer('vit'); showVStep(0);
  lab.timers.vit = setInterval(() => {
    if (lab.vStep >= lab.vit.T) return stopTimer('vit');
    showVStep(lab.vStep + 1);
  }, lab.vit.T > 14 ? 350 : 900);
};

/* ---------- 5 · RESULTADO ---------- */
function bitsToText(bits) {
  const bytes = [];
  for (let i = 0; i + 8 <= bits.length; i += 8) bytes.push(parseInt(bits.slice(i, i + 8).join(''), 2));
  return new TextDecoder('utf-8').decode(new Uint8Array(bytes)).replace(/[\u0000-\u001f\u007f]/g, '\uFFFD');
}
function renderResult() {
  const v = lab.vit, injected = lab.flips.size;
  const ok = bitStr(v.bits) === bitStr(lab.msg);
  const fixedTx = encode(v.bits).out;                       // lo que el decodificador cree que se transmitió
  const corrected = []; fixedTx.forEach((b, i) => { if (b !== lab.rx[i]) corrected.push(i); });
  const detected = v.finalMetric > 0;

  const b = $('resBanner');
  if (ok && injected === 0) {
    b.className = 'result-banner text-bg-success';
    b.innerHTML = '<div class="h5 mb-1">Transmisión limpia</div>No se detectaron errores (métrica final 0). Mensaje recibido tal cual.';
  } else if (ok) {
    b.className = 'result-banner text-bg-success';
    b.innerHTML = `<div class="h5 mb-1">${injected} error${injected > 1 ? 'es' : ''} detectado${injected > 1 ? 's' : ''} y corregido${injected > 1 ? 's' : ''}</div>Viterbi encontró el camino a distancia ${v.finalMetric} de lo recibido y recuperó el mensaje original.`;
  } else {
    b.className = 'result-banner text-bg-danger';
    b.innerHTML = `<div class="h5 mb-1">No se pudo recuperar el mensaje</div>` +
      (detected ? `Se detectaron discrepancias (métrica final ${v.finalMetric}) pero el patrón de ${injected} errores supera lo que el código puede corregir con certeza (d<sub>free</sub>=5 → 2 errores).`
                : `Los errores coincidieron con otra palabra de código válida: no hubo forma de detectarlos.`);
  }
  // Mensaje en lenguaje natural: cada 8 bits = 1 byte UTF-8 (si hubo errores sin corregir, aparecen caracteres rotos)
  $('resOrigTxtWrap').classList.toggle('d-none', !lab.textMode);
  $('resDecTxtWrap').classList.toggle('d-none', !lab.textMode);
  if (lab.textMode) {
    const o = bitsToText(lab.msg), d = bitsToText(v.bits);
    $('resOrigTxt').textContent = o;
    $('resDecTxt').textContent = d;
    $('resDecTxt').className = 'res-text ' + (d === o ? 'ok' : 'bad');
  }
  renderSimple($('resOrig'), lab.msg);
  renderSimple($('resDec'), v.bits, i => v.bits[i] === lab.msg[i] ? 'fixed' : 'flipped');
  renderPairs($('resFix'), lab.rx, { flushMark: true, cls: i => corrected.includes(i) ? 'fixed' : (lab.flips.has(i) ? 'flipped' : '') });
  const li = [
    `Errores inyectados en el canal: <b>${injected}</b>` + (injected ? ` (posiciones ${[...lab.flips].sort((a, b) => a - b).map(i => i + 1).join(', ')})` : ''),
    `Bits que el decodificador corrigió en la secuencia recibida: <b>${corrected.length}</b>` + (corrected.length ? ` (posiciones ${corrected.map(i => i + 1).join(', ')}, en verde)` : ''),
    `Métrica final del camino óptimo: <b>${v.finalMetric}</b> · estado final ${stateLabel(v.finalState)}`
  ];
  $('resStats').innerHTML = li.map(x => '<li>' + x + '</li>').join('');
}
$('btnRetry').onclick = () => { lockFrom(4); lab.flips = new Set(); renderChannel(); scrollTo(3); };
$('btnNew').onclick = () => { lockFrom(2); window.scrollTo({ top: 0, behavior: 'smooth' }); $(inputMode === 'bits' ? 'msgInput' : 'textInput').focus(); };

/* =====================================================================
 *  MODO APRENDER
 * ===================================================================== */
(function buildTransTable() {
  let h = '<thead class="table-light"><tr><th>Estado S₁S₂</th><th>u</th><th>O₁O₂</th><th>Siguiente</th></tr></thead><tbody>';
  for (let s = 0; s < NSTATES; s++) for (let u = 0; u < 2; u++) {
    const t = transition(s, u);
    h += `<tr><td>${u === 0 ? `<b>${stateLabel(s)}</b>` : ''}</td><td>${u}</td><td>${t.o1}${t.o2}</td><td>${stateLabel(t.next)}</td></tr>`;
  }
  $('transTable').innerHTML = h + '</tbody>';
})();
function goToLab() { bootstrap.Tab.getOrCreateInstance(document.querySelector('[data-bs-target="#modeLab"]')).show(); }
$('goLab').onclick = goToLab; $('goLab2').onclick = goToLab;

/* ---------- Navegación de la lección ---------- */
const LESSONS = ['La idea', 'El laboratorio', 'Viterbi', 'Distancia libre', 'Errores separados', 'Resultado y mejoras'];
const lsState = { cur: 0, seen: {} };
LESSONS.forEach((t, i) => {
  const b = document.createElement('button');
  b.type = 'button'; b.className = 'btn btn-sm btn-outline-primary'; b.textContent = (i + 1) + '. ' + t;
  b.onclick = () => lessonShow(i, true); $('lsPills').appendChild(b);
});
function lessonShow(i, scroll) {
  lsState.cur = Math.max(0, Math.min(LESSONS.length - 1, i));
  LESSONS.forEach((_, k) => $('ls' + k).classList.toggle('d-none', k !== lsState.cur));
  [...$('lsPills').children].forEach((b, k) => { b.className = 'btn btn-sm ' + (k === lsState.cur ? 'btn-primary' : 'btn-outline-primary'); });
  $('lsCount').textContent = 'Parte ' + (lsState.cur + 1) + ' de ' + LESSONS.length;
  $('lsBar').style.width = (100 * (lsState.cur + 1) / LESSONS.length) + '%';
  $('lsPrev').disabled = lsState.cur === 0;
  $('lsNext').classList.toggle('d-none', lsState.cur === LESSONS.length - 1);
  pipeStop(); acsStop();
  if (scroll) $('lsTop').scrollIntoView({ behavior: 'smooth', block: 'start' });
  if (!lsState.seen[lsState.cur]) {                      // las animaciones arrancan solas la primera vez
    lsState.seen[lsState.cur] = true;
    if (lsState.cur === 1) pipePlay();
    if (lsState.cur === 2) acsPlay();
    if (lsState.cur === 3) drawDuel();
  }
}
$('lsPrev').onclick = () => lessonShow(lsState.cur - 1, true);
$('lsNext').onclick = () => lessonShow(lsState.cur + 1, true);

/* ---------- Parte 2: recorrido del laboratorio con un ejemplo real ---------- */
const PIPE = (() => {
  const msg = [1, 0, 1, 1], enc = encode(msg), flips = [2, 7];
  const rx = enc.out.map((b, i) => flips.includes(i) ? b ^ 1 : b), vit = viterbi(rx);
  const pairs = (arr, mark) => { const o = []; for (let p = 0; p < arr.length / 2; p++) {
      const f = k => (mark && mark.includes(2 * p + k)) ? `<span class="bad-bit">${arr[2 * p + k]}</span>` : arr[2 * p + k];
      o.push(f(0) + '' + f(1)); } return o.join(' '); };
  const dec = vit.bits.join('');
  return [
    { t: 'Ingreso', v: msg.join(''), d: `<b>1. Ingreso.</b> Escribís bits (1 a 32) o un texto de hasta 4 caracteres, que se traduce a 8 bits por carácter. En este ejemplo el mensaje es <span class="f">${msg.join('')}</span>.` },
    { t: 'Codificación', v: pairs(enc.out), d: `<b>2. Codificación.</b> El codificador de K=3 agrega 2 ceros de relleno (<span class="f">${msg.join('')}00</span>) y emite 2 bits por cada bit de entrada: <span class="f">${pairs(enc.out)}</span>. Son ${enc.out.length} bits para ${msg.length} de información: ese es el costo de la redundancia.` },
    { t: 'Canal', v: pairs(rx, flips), d: `<b>3. Canal.</b> Cada bit puede invertirse, con un clic o con probabilidad <i>p</i>. Acá se invierten el 3.º y el 8.º bit (subrayados): <span class="f">${pairs(rx, flips)}</span>. Son dos errores separados.` },
    { t: 'Viterbi', v: 'métrica final ' + vit.finalMetric, d: `<b>4. Viterbi.</b> En cada uno de los ${vit.T} pasos compara el par recibido contra lo esperado de cada rama (distancia de Hamming), suma, compara y se queda con el mejor camino por estado (ACS). Al final retrocede desde el estado 00 (traceback). La métrica final, <b>${vit.finalMetric}</b>, es la cantidad de bits que tuvo que explicar como errores.` },
    { t: 'Resultado', v: msg.join('') + ' → ' + dec, d: `<b>5. Resultado.</b> Compara original y decodificado: <span class="f">${msg.join('')} → ${dec}</span>. ${dec === msg.join('') ? 'Dos errores separados, corregidos.' : 'No se pudo recuperar.'} Si el patrón de errores fuera demasiado fuerte, el banner lo marcaría en rojo.` }
  ];
})();
const pipe = { i: -1, timer: null };
(function buildPipe() {
  PIPE.forEach((p, i) => {
    const col = document.createElement('div'); col.className = 'col';
    col.innerHTML = `<div class="stage" data-i="${i}"><div class="stage-n">${i + 1}</div><div class="stage-t">${p.t}</div><div class="stage-v">${p.v}</div></div>`;
    col.firstChild.onclick = () => { pipeStop(); pipeShow(i); };
    $('pipeRow').appendChild(col);
  });
})();
function pipeShow(i) {
  pipe.i = i;
  document.querySelectorAll('#pipeRow .stage').forEach((el, k) => { el.classList.toggle('active', k === i); el.classList.toggle('done', k < i); });
  $('pipeFill').style.width = (100 * (i + 1) / PIPE.length) + '%';
  $('pipeDetail').innerHTML = PIPE[i].d;
}
function pipeStop() { if (pipe.timer) { clearInterval(pipe.timer); pipe.timer = null; } $('pipePlay').innerHTML = ICON_PLAY; }
function pipePlay() {
  if (pipe.timer) { pipeStop(); return; }
  pipeShow(0); $('pipePlay').innerHTML = ICON_PAUSE;
  pipe.timer = setInterval(() => { if (pipe.i >= PIPE.length - 1) return pipeStop(); pipeShow(pipe.i + 1); }, 2800);
}
$('pipePlay').onclick = pipePlay;
$('pipeNext').onclick = () => { pipeStop(); pipeShow(pipe.i >= PIPE.length - 1 ? 0 : pipe.i + 1); };
$('pipeReset').onclick = () => { pipeStop(); pipeShow(0); };
pipeShow(0);

/* ---------- Parte 3: animación del ACS (Add - Compare - Select) ---------- */
const ACS_CAP = [
  'Dos caminos llegan al mismo estado: uno desde el estado A (métrica acumulada 2) y otro desde el B (métrica 1).',
  '<b>Add (sumar).</b> A cada camino se le suma la distancia de Hamming de su rama: A aporta 0 (coincide con lo recibido), B aporta 2 (difiere en los dos bits). Totales: 2 y 3.',
  '<b>Compare (comparar).</b> Se comparan los totales: 2 contra 3. El camino que viene de A está más cerca de lo recibido.',
  '<b>Select (seleccionar).</b> Sobrevive el camino de A y el estado destino queda con métrica 2. El de B se descarta para siempre: nunca podría ser parte del mejor camino, porque ambos tienen el mismo futuro.'
];
const acs = { step: 0, timer: null };
function acsShow(n) { acs.step = n; $('acsSvg').setAttribute('data-step', n); $('acsCap').innerHTML = ACS_CAP[n]; }
function acsStop() { if (acs.timer) { clearInterval(acs.timer); acs.timer = null; } $('acsPlay').innerHTML = ICON_PLAY; }
function acsPlay() {
  if (acs.timer) { acsStop(); return; }
  acsShow(0); $('acsPlay').innerHTML = ICON_PAUSE;
  acs.timer = setInterval(() => { if (acs.step >= 3) return acsStop(); acsShow(acs.step + 1); }, 2600);
}
$('acsPlay').onclick = acsPlay;
$('acsNext').onclick = () => { acsStop(); acsShow(acs.step >= 3 ? 0 : acs.step + 1); };
$('acsReset').onclick = () => { acsStop(); acsShow(0); };
acsShow(0);

/* ---------- Parte 4: el duelo entre dos caminos ---------- */
const DUEL_A = encode([0]).out;           // 000000  (camino verdadero: mensaje 0)
const DUEL_B = encode([1]).out;           // 111011  (camino alternativo: mensaje 1)
const duel = { flips: new Set() };
const dist = (a, b) => a.reduce((n, x, i) => n + (x !== b[i] ? 1 : 0), 0);
function drawDuel() {
  const rx = DUEL_A.map((b, i) => duel.flips.has(i) ? b ^ 1 : b);
  renderPairs($('duelRx'), rx, { cls: i => duel.flips.has(i) ? 'flipped' : '',
    click: i => { duel.flips.has(i) ? duel.flips.delete(i) : duel.flips.add(i); drawDuel(); } });
  renderPairs($('duelA'), DUEL_A, { cls: i => rx[i] !== DUEL_A[i] ? 'flipped' : '' });
  renderPairs($('duelB'), DUEL_B, { cls: i => rx[i] !== DUEL_B[i] ? 'flipped' : '' });
  const dA = dist(rx, DUEL_A), dB = dist(rx, DUEL_B), n = duel.flips.size;
  [['barA', dA], ['barB', dB]].forEach(([id, d]) => { $(id).style.width = Math.max(2.2, d / 6 * 100 * .8) + '%'; $(id).textContent = d; });
  $('barA').classList.toggle('win', dA < dB); $('barB').classList.toggle('win', dB < dA);
  const v = $('duelVerdict');
  if (dA < dB) { v.className = 'verdict ok'; v.textContent = n === 0 ? 'Sin errores: el camino A coincide exacto. Viterbi elige el mensaje 0.' : `Con ${n} error${n > 1 ? 'es' : ''}: A está a ${dA} y B a ${dB}. Viterbi elige el mensaje 0 (correcto).`; }
  else { v.className = 'verdict no'; v.textContent = `Con ${n} errores: A está a ${dA} y B a ${dB}. B quedó más cerca, así que Viterbi elige el mensaje 1: error de decodificación.`; }
}
const duelSet = arr => { duel.flips = new Set(arr); drawDuel(); };
$('duel2').onclick = () => duelSet([0, 3]);
$('duel3').onclick = () => duelSet([0, 1, 2]);
$('duelClear').onclick = () => duelSet([]);
drawDuel();

/* ---------- Parte 5: experimento con el motor real ---------- */
const EXP_TYPES = [['rand', 'Aleatorios', '#0d6efd'], ['spread', 'Separados', '#198754'], ['burst', 'Ráfaga (consecutivos)', '#fd7e14']];
/** Una transmisión simulada: devuelve true si Viterbi recupera el mensaje completo. */
function lessonTrial(type, k) {
  const L = 16, rnd = m => Math.floor(Math.random() * m);
  const msg = Array.from({ length: L }, () => rnd(2)), tx = encode(msg).out, rx = tx.slice(), n = tx.length;
  if (type === 'rand') { const pos = new Set(); while (pos.size < k) pos.add(rnd(n)); pos.forEach(i => rx[i] ^= 1); }
  else if (type === 'spread') { const step = Math.floor(n / k); for (let j = 0; j < k; j++) rx[j * step + rnd(Math.max(1, step - 6))] ^= 1; }
  else { const st = rnd(n - k + 1); for (let j = 0; j < k; j++) rx[st + j] ^= 1; }
  return viterbi(rx).bits.join('') === msg.join('');
}
const CH = { x0: 50, x1: 770, y0: 270, y1: 40 };
function drawExpFrame() {
  const sv = $('expSvg'); sv.innerHTML = '';
  const ns = 'http://www.w3.org/2000/svg', mk = (t, a, txt) => { const e = document.createElementNS(ns, t); for (const q in a) e.setAttribute(q, a[q]); if (txt !== undefined) e.textContent = txt; sv.appendChild(e); return e; };
  for (let p = 0; p <= 100; p += 25) {
    const y = CH.y0 - (CH.y0 - CH.y1) * p / 100;
    mk('line', { x1: CH.x0, x2: CH.x1, y1: y, y2: y, stroke: '#e1e8f0' });
    mk('text', { x: CH.x0 - 8, y: y + 4, 'text-anchor': 'end' }, p + ' %');
  }
  const gw = (CH.x1 - CH.x0) / 8;
  for (let k = 1; k <= 8; k++) mk('text', { x: CH.x0 + gw * (k - .5), y: CH.y0 + 20, 'text-anchor': 'middle', 'font-weight': 700 }, k + (k === 1 ? ' error' : ' errores'));
  mk('line', { x1: CH.x0 + gw * 2, x2: CH.x0 + gw * 2, y1: CH.y1 - 10, y2: CH.y0, stroke: '#6c757d', 'stroke-dasharray': '5 4' });
  mk('text', { x: CH.x0 + gw * 2 - 6, y: CH.y1 - 16, 'text-anchor': 'end', fill: '#6c757d' }, 'garantizado hasta aquí');
  EXP_TYPES.forEach(([, name, col], i) => { mk('rect', { x: 330 + i * 150, y: 6, width: 12, height: 12, rx: 3, fill: col }); mk('text', { x: 348 + i * 150, y: 16 }, name); });
}
function addExpBar(ti, k, pct) {
  const sv = $('expSvg'), ns = 'http://www.w3.org/2000/svg', gw = (CH.x1 - CH.x0) / 8, bw = 22;
  const x = CH.x0 + gw * (k - 1) + (gw - 3 * bw - 6) / 2 + ti * (bw + 3), h = (CH.y0 - CH.y1) * pct / 100;
  const r = document.createElementNS(ns, 'rect');
  [['x', x], ['y', CH.y0 - h], ['width', bw], ['height', Math.max(h, 1)], ['rx', 3], ['fill', EXP_TYPES[ti][2]], ['class', 'bar']].forEach(([a, v]) => r.setAttribute(a, v));
  const tt = document.createElementNS(ns, 'title'); tt.textContent = EXP_TYPES[ti][1] + ', ' + k + ' errores: ' + pct.toFixed(0) + ' %'; r.appendChild(tt);
  sv.appendChild(r);
  const t = document.createElementNS(ns, 'text'); t.setAttribute('x', x + bw / 2); t.setAttribute('y', CH.y0 - h - 4); t.setAttribute('text-anchor', 'middle'); t.setAttribute('font-size', 10); t.style.fontSize = '10px';
  t.textContent = pct.toFixed(0); sv.appendChild(t);
  requestAnimationFrame(() => requestAnimationFrame(() => r.classList.add('go')));
}
let expRunning = false;
async function runExperiment() {
  if (expRunning) return; expRunning = true;
  $('expBtn').disabled = true; $('expBtn').textContent = 'Simulando...';
  drawExpFrame();
  const N = 300, res = [[], [], []];
  for (let k = 1; k <= 8; k++) {
    EXP_TYPES.forEach(([type], ti) => { let ok = 0; for (let n = 0; n < N; n++) if (lessonTrial(type, k)) ok++; res[ti][k - 1] = 100 * ok / N; addExpBar(ti, k, res[ti][k - 1]); });
    await sleep(70);
  }
  const f = ti => res[ti][4].toFixed(0) + ' %';
  $('expCap').innerHTML = `<b>Lectura:</b> hasta 2 errores todo da 100 %: es la garantía. Con 5 errores, los aleatorios se corrigen el ${f(0)} de las veces, los separados el ${f(1)} y la ráfaga el ${f(2)}. No hay un umbral en 5: lo que decide es cuán <b>juntos</b> caen los errores, y la ráfaga ya falla desde 3.`;
  $('expBtn').disabled = false; $('expBtn').textContent = 'Repetir experimento'; expRunning = false;
}
$('expBtn').onclick = runExperiment;
drawExpFrame();
lessonShow(0, false);

/* =====================================================================
 *  MODO DESAFÍOS  (las respuestas se calculan con el propio motor)
 * ===================================================================== */
const flipAt = (bits, idxs) => bits.map((b, i) => idxs.includes(i) ? b ^ 1 : b);
const CH_RX = flipAt(encode(toBits('1101')).out, [3]);
const CHALLENGES = [
  { q: 'Codificá a mano el mensaje <b class="mono">101</b> (con flushing). Escribí los 10 bits resultantes.',
    ans: bitStr(encode([1, 0, 1]).out), hints: ['Usá O₁ = u⊕S₁⊕S₂ y O₂ = u⊕S₂. Empezás en estado 00.', 'No te olvides de los 2 ceros finales: son 5 pares de salida.', 'El primer par es 11 (entra 1 con estado 00).'] },
  { q: '¿Cuántos bits transmite el canal para un mensaje de <b>5 bits</b> (incluyendo flushing)?',
    ans: '14', hints: ['R = 1/2 → 2 bits por cada bit de entrada.', 'La entrada total es 5 + (K−1) bits.'] },
  { q: '¿Cuántos <b>estados</b> tiene el enrejado para K = 3?',
    ans: '4', hints: ['Estados = 2^(K−1).'] },
  { q: `Se recibió <b class="mono">${CH_RX.join('')}</b> (mensaje de 4 bits + flush, con <u>un</u> error de canal). ¿Cuál fue el mensaje original?`,
    ans: '1101', hints: ['Separá en pares de 2 bits y calculá la distancia de Hamming contra cada rama.', 'Pegá la secuencia como mensaje, codificá, e inyectá el mismo error en el laboratorio para comparar.', 'El camino óptimo termina en el estado 00 con métrica 1.'] },
  { q: 'Con d<sub>free</sub> = 5, ¿cuántos errores puede corregir <b>con certeza</b> el decodificador (en una ventana corta)?',
    ans: '2', hints: ['t = ⌊(d_free − 1)/2⌋'] }
];
const chState = JSON.parse((() => { try { return localStorage.getItem('feclab_ch') || '{}'; } catch (e) { return '{}'; } })());
function saveCh() { try { localStorage.setItem('feclab_ch', JSON.stringify(chState)); } catch (e) { /* almacenamiento no disponible */ } }
function renderChallenges() {
  const box = $('chList'); box.innerHTML = '';
  CHALLENGES.forEach((c, i) => {
    const solved = !!chState[i], hints = (chState['h' + i] || 0);
    const col = document.createElement('div'); col.className = 'col-md-6';
    col.innerHTML = `<div class="card p-3 h-100 ${solved ? 'border border-success' : ''}">
      <div class="d-flex justify-content-between mb-1"><b>Desafío ${i + 1}</b>${solved ? '<span class="badge text-bg-success">resuelto</span>' : ''}</div>
      <p>${c.q}</p>
      <div class="input-group mb-2"><input class="form-control mono" id="ans${i}" placeholder="tu respuesta" ${solved ? 'disabled value="' + c.ans + '"' : ''}>
        <button class="btn btn-primary" data-chk="${i}" ${solved ? 'disabled' : ''}>Verificar</button></div>
      <div id="fb${i}" class="small mb-2"></div>
      ${Array.from({ length: hints }, (_, k) => `<div class="hint-box p-2 small mb-1"><b>Pista:</b> ${c.hints[k]}</div>`).join('')}
      ${!solved && hints < c.hints.length ? `<button class="btn btn-sm btn-outline-warning" data-hint="${i}">Pedir pista (${hints}/${c.hints.length})</button>` : ''}
    </div>`;
    box.appendChild(col);
  });
  const n = CHALLENGES.filter((_, i) => chState[i]).length;
  $('chScore').textContent = `${n} / ${CHALLENGES.length}`;
  $('chBar').style.width = (100 * n / CHALLENGES.length) + '%';
  box.querySelectorAll('[data-chk]').forEach(b => b.onclick = () => {
    const i = +b.dataset.chk, val = $('ans' + i).value.replace(/[\s\-,]/g, '');
    if (val === CHALLENGES[i].ans) { chState[i] = 1; saveCh(); renderChallenges(); }
    else { $('fb' + i).innerHTML = '<span class="text-danger">No es correcto, probá de nuevo o pedí una pista.</span>'; }
  });
  box.querySelectorAll('[data-hint]').forEach(b => b.onclick = () => {
    const i = +b.dataset.hint; chState['h' + i] = (chState['h' + i] || 0) + 1; saveCh(); renderChallenges();
  });
}
$('chReset').onclick = () => {
  const n = CHALLENGES.filter((_, i) => chState[i]).length;
  $('chResetCount').textContent = `${n} de ${CHALLENGES.length} resueltos`;
  bootstrap.Modal.getOrCreateInstance($('chResetModal')).show();
};
$('chResetConfirm').onclick = () => {
  Object.keys(chState).forEach(k => delete chState[k]);
  saveCh(); renderChallenges();
  bootstrap.Modal.getOrCreateInstance($('chResetModal')).hide();
};
renderChallenges();
