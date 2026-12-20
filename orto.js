/* INSEDE · Corrector ortográfico mientras la TS escribe en los cuadros de texto (observaciones, conclusión, motivo…).
   - Revisa cada palabra con el diccionario de español de México (LibreOffice, licencia MPL/LGPL/GPL) en segundo plano.
   - Corrige solo (con opción de Deshacer) los errores claros: acentos que faltan, letras cambiadas de lugar
     y la lista de errores frecuentes de INSEDE. En los demás casos muestra sugerencias para tocar.
   - Si la TS escribe la misma palabra de la misma manera más de 3 veces y no está en el diccionario, se da por buena
     y ya no se marca ni se corrige (se guarda en este dispositivo). También puede tocar «Así está bien».
   - Los nombres propios (palabras con mayúscula a media oración), siglas y números no se revisan. */
(function () {
  'use strict';
  const UMBRAL = 3, LSA = 'insede-orto-aprendidas', LSC = 'insede-orto-cuenta';
  const EXTRA = ['insede', 'ts', 'coto', 'fracc', 'fraccionamiento', 'colegiatura', 'colegiaturas', 'extraescolar', 'extraescolares', 'socioeconómico', 'socioeconómica', 'monoparental', 'reconstituida', 'whatsapp', 'uber', 'didi', 'infonavit', 'fovissste', 'imss', 'issste', 'sat', 'curp', 'rfc', 'tdah', 'tea'];
  const lee = (k) => { try { return JSON.parse(localStorage.getItem(k) || '{}') || {}; } catch (x) { return {}; } };
  const graba = (k, v) => { try { localStorage.setItem(k, JSON.stringify(v)); } catch (x) {} };
  const sinAc = (s) => String(s).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();
  let A = lee(LSA), C = lee(LSC);
  window.ortoAprendida = (w) => !!A[String(w).toLowerCase()];

  /* ---------- Diccionario en segundo plano (no traba la pantalla) ---------- */
  let W = null, listo = false, n = 0;
  const pend = new Map(), cache = new Map();
  function arranca() {
    if (W || !window.Worker) return;
    try {
      W = new Worker('orto-worker.js');
      W.onmessage = (e) => {
        const m = e.data || {};
        if (m.listo) { listo = true; W.postMessage({ extra: EXTRA }); document.querySelectorAll('textarea').forEach((t) => { if (!base.has(t)) base.set(t, cuenta(t.value)); }); return; }
        const cb = pend.get(m.id); if (cb) { pend.delete(m.id); cb(m.r || {}); }
      };
      W.onerror = () => { W = null; };
    } catch (x) { W = null; }
  }
  function revisa(pals) {
    const faltan = pals.filter((p) => !cache.has(p));
    if (!faltan.length || !W || !listo) return Promise.resolve();
    return new Promise((ok) => { const i = ++n; pend.set(i, (r) => { Object.keys(r).forEach((k) => cache.set(k, r[k])); ok(); }); W.postMessage({ id: i, palabras: faltan }); setTimeout(() => { if (pend.has(i)) { pend.delete(i); ok(); } }, 8000); });
  }

  /* ---------- Palabras del texto ---------- */
  const RX = /\p{L}+/gu;
  function palabras(t) {
    const out = []; let m; RX.lastIndex = 0;
    while ((m = RX.exec(t))) {
      const w = m[0], a = m.index, b = a + w.length;
      if (w.length < 3 || /\d/.test(t[b] || '') || /[\d@_/]/.test(t[a - 1] || '')) continue;
      if (w.length > 1 && w === w.toUpperCase()) continue;   // siglas
      const inicio = /(^|[.!?¿¡\n])[\s"«(]*$/.test(t.slice(0, a));
      if (w[0] !== w[0].toLowerCase() && !inicio) continue;   // nombre propio a media oración
      out.push({ w, l: w.toLowerCase(), a, b });
    }
    return out;
  }
  function cuenta(t) { const m = new Map(); palabras(t).forEach((p) => m.set(p.l, (m.get(p.l) || 0) + 1)); return m; }
  const base = new WeakMap(), respetar = new Set();

  function dl(a, b) {   // distancia de edición con transposición
    const d = []; for (let i = 0; i <= a.length; i++) { d[i] = [i]; } for (let j = 0; j <= b.length; j++) d[0][j] = j;
    for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) {
      const c = a[i - 1] === b[j - 1] ? 0 : 1; d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + c);
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) d[i][j] = Math.min(d[i][j], d[i - 2][j - 2] + 1);
    }
    return d[a.length][b.length];
  }
  const forma = (orig, r) => orig[0] !== orig[0].toLowerCase() ? r[0].toUpperCase() + r.slice(1) : r;
  function arreglo(p) {   // corrección automática segura, o null
    if (respetar.has(p.l)) return null;
    if (typeof window.corrPal === 'function') { const r = window.corrPal(p.l, false); if (r && r.toLowerCase() !== p.l) return r.toLowerCase(); }
    const c = cache.get(p.l); if (!c || c.ok || !c.sug || !c.sug.length) return null;
    const ac = c.sug.find((s) => sinAc(s) === sinAc(p.l) && s.toLowerCase() !== p.l); if (ac) return ac.toLowerCase();
    if (c.sug.length === 1 && p.l.length >= 5 && dl(p.l, c.sug[0].toLowerCase()) <= 1) return c.sug[0].toLowerCase();
    return null;
  }

  /* ---------- Revisión de un cuadro de texto ---------- */
  let poniendo = false;
  async function procesa(t, todo) {
    if (!t.isConnected) return;
    const txt = t.value, car = document.activeElement === t && !todo ? t.selectionStart : -1;
    const P = palabras(txt).filter((p) => !(car >= p.a && car <= p.b));   // la palabra que está escribiendo no se toca
    await revisa([...new Set(P.map((p) => p.l))]);
    if (t.value !== txt) return;   // siguió escribiendo; se revisa en la siguiente pausa
    /* conteo: solo palabras nuevas que no están en el diccionario */
    const ant = base.get(t) || new Map(), ahora = cuenta(txt);
    ahora.forEach((k, w) => { const c = cache.get(w); if (!c || c.ok || A[w]) return; const nuevas = k - (ant.get(w) || 0); if (nuevas > 0) { C[w] = (C[w] || 0) + nuevas; if (C[w] > UMBRAL) { A[w] = 1; delete C[w]; } } });
    graba(LSC, C); graba(LSA, A); base.set(t, ahora);
    const malas = P.filter((p) => !A[p.l] && (window.corrPal && window.corrPal(p.l, false).toLowerCase() !== p.l || (cache.get(p.l) && !cache.get(p.l).ok)));
    const auto = [], dudas = new Map();
    malas.forEach((p) => { const r = arreglo(p); if (r) auto.push([p, forma(p.w, r)]); else if (cache.get(p.l)) dudas.set(p.l, p); });
    if (auto.length) {
      let v = txt, sel = t.selectionStart, delta = 0;
      auto.slice().sort((x, y) => y[0].a - x[0].a).forEach(([p, r]) => { v = v.slice(0, p.a) + r + v.slice(p.b); if (p.b <= sel) delta += r.length - p.w.length; });
      const previo = txt; pon(t, v, sel + delta);
      aviso(auto.map(([p, r]) => p.w + ' → ' + r).join(', '), () => { auto.forEach(([p]) => { respetar.add(p.l); C[p.l] = (C[p.l] || 0) + 1; if (C[p.l] > UMBRAL) { A[p.l] = 1; delete C[p.l]; } }); graba(LSC, C); graba(LSA, A); pon(t, previo, sel); base.set(t, cuenta(previo)); procesa(t, true); });
    }
    chips(t, [...dudas.values()]);
  }
  function pon(t, v, pos) { poniendo = true; t.value = v; try { if (document.activeElement === t) t.setSelectionRange(pos, pos); } catch (x) {} t.dispatchEvent(new Event('input', { bubbles: true })); poniendo = false; base.set(t, cuenta(v)); }
  function reemplaza(t, l, r) {
    const P = palabras(t.value).filter((p) => p.l === l); if (!P.length) return;
    let v = t.value; P.slice().reverse().forEach((p) => { v = v.slice(0, p.a) + forma(p.w, r) + v.slice(p.b); }); pon(t, v, v.length);
  }

  /* ---------- Sugerencias bajo el cuadro ---------- */
  function chips(t, L) {
    let box = t.nextElementSibling && t.nextElementSibling.classList && t.nextElementSibling.classList.contains('orto') ? t.nextElementSibling : null;
    if (!L.length) { if (box) box.remove(); return; }
    if (!box) { box = document.createElement('div'); box.className = 'orto'; t.after(box); }
    box.replaceChildren();
    const b = (txt, cls, fn) => { const e = document.createElement('button'); e.type = 'button'; e.className = cls; e.textContent = txt; e.addEventListener('mousedown', (ev) => ev.preventDefault()); e.addEventListener('click', fn); return e; };
    L.slice(0, 5).forEach((p) => {
      const c = cache.get(p.l) || {}, fila = document.createElement('div'); fila.className = 'ofila';
      const q = document.createElement('span'); q.className = 'opal'; q.textContent = '«' + p.w + '»'; fila.append(q);
      (c.sug || []).slice(0, 3).forEach((s) => fila.append(b(forma(p.w, s), 'osug', () => { reemplaza(t, p.l, s.toLowerCase()); procesa(t, true); })));
      fila.append(b('Así está bien', 'ook', () => { A[p.l] = 1; delete C[p.l]; graba(LSA, A); graba(LSC, C); procesa(t, true); }));
      box.append(fila);
    });
  }
  let tAv = null;
  function aviso(txt, deshacer) {
    let e = document.getElementById('ortoAv');
    if (!e) { e = document.createElement('div'); e.id = 'ortoAv'; e.setAttribute('role', 'status'); document.body.append(e); }
    const s = document.createElement('span'); s.textContent = 'Corregí: ' + txt;
    const u = document.createElement('button'); u.type = 'button'; u.textContent = 'Deshacer';
    u.addEventListener('mousedown', (ev) => ev.preventDefault()); u.addEventListener('click', () => { e.hidden = true; deshacer(); });
    e.replaceChildren(s, u); e.hidden = false; clearTimeout(tAv); tAv = setTimeout(() => { e.hidden = true; }, 6000);
  }

  /* ---------- Conexión con todos los cuadros de texto de la app ---------- */
  const timers = new WeakMap();
  document.addEventListener('focusin', (e) => { const t = e.target; if (t && t.tagName === 'TEXTAREA') { arranca(); if (!base.has(t)) base.set(t, cuenta(t.value)); } });
  document.addEventListener('input', (e) => { const t = e.target; if (poniendo || !t || t.tagName !== 'TEXTAREA') return; if (!base.has(t)) base.set(t, cuenta(t.value)); clearTimeout(timers.get(t)); timers.set(t, setTimeout(() => procesa(t, false), 900)); });
  document.addEventListener('focusout', (e) => { const t = e.target; if (t && t.tagName === 'TEXTAREA') { clearTimeout(timers.get(t)); setTimeout(() => procesa(t, true), 50); } });
})();
