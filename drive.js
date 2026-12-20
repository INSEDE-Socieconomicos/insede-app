/* INSEDE · Funciones de la app instalable:
   - Descargas de Excel/PDF fuera de Claude
   - Fotos de documentos (se guardan en el dispositivo)
   - Envío del estudio a Google Drive (carpeta por colegio) */

/* ---------- Modo desarrollador (solo pruebas) ----------
   Se entra con un usuario de Oficina (validado en el servidor). Trabaja con su propio almacenamiento en este dispositivo,
   no envía nada al servidor (solo puede leer las copias de los borradores) y nunca toca lo que capturan las TS. */
const LSDEV = 'insede-dev';
const DEV = !/[?&]oficina=1\b/.test(location.search) && /[?&]dev=1\b/.test(location.search) && (() => { try { return !!sessionStorage.getItem(LSDEV); } catch (x) { return false; } })();
const devCred = () => { try { return JSON.parse(sessionStorage.getItem(LSDEV) || 'null'); } catch (x) { return null; } };
if (DEV) {
  const f0 = window.fetch.bind(window), LIBRE = /^(borradores|borrador_ver)$/;
  window.fetch = (u, o) => {
    const url = String((u && u.url) || u); let ac = '';
    try { ac = JSON.parse((o && o.body) || '{}').accion || ''; } catch (x) {}
    if (/script\.google|googleusercontent|googleapis|\/exec\b/.test(url) && !LIBRE.test(ac))
      return Promise.resolve(new Response(JSON.stringify({ ok: false, error: 'Modo prueba: no se envía nada al servidor.' }), { headers: { 'Content-Type': 'application/json' } }));
    return f0(u, o);
  };
}

/* ---------- Descargas ---------- */
window.DLweb = {
  async save({ filename, data }) {
    const tipo = filename.endsWith('.pdf') ? 'application/pdf' : 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';
    const file = new File([data], filename, { type: tipo });
    const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
    if (ios && navigator.canShare && navigator.canShare({ files: [file] })) {
      try { await navigator.share({ files: [file], title: filename }); return; }
      catch (e) { if (e && e.name === 'AbortError') throw { code: 'declined' }; }
    }
    const u = URL.createObjectURL(file), a = document.createElement('a');
    a.href = u; a.download = filename; document.body.append(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(u), 60000);
  }
};

/* ---------- Base de datos local para fotos (IndexedDB) ---------- */
const FDB = (() => {
  let p;
  const db = () => p || (p = new Promise((ok, no) => {
    const r = indexedDB.open('insede', 1);
    r.onupgradeneeded = () => { const s = r.result.createObjectStore('fotos', { keyPath: 'id', autoIncrement: true }); s.createIndex('clave', 'clave'); };
    r.onsuccess = () => ok(r.result); r.onerror = () => no(r.error);
  }));
  const tx = async (modo, fn) => { const d = await db(); return new Promise((ok, no) => { const t = d.transaction('fotos', modo), s = t.objectStore('fotos'); const res = fn(s); t.oncomplete = () => ok(res && res.result); t.onerror = () => no(t.error); }); };
  return {
    agregar: (f) => tx('readwrite', (s) => s.add(f)),
    quitar: (id) => tx('readwrite', (s) => s.delete(id)),
    deClave: (c) => tx('readonly', (s) => s.index('clave').getAll(c)),
  };
})();

const TIPOS_DOC = ['Comprobante de ingresos', 'Identificación del padre', 'Identificación de la madre', 'Comprobante de domicilio', 'Boleta de calificaciones', 'Fachada de la vivienda', 'Otro documento'];

/* Reduce la foto a máx. 1600 px y la guarda como JPEG (ligera para subir) */
async function comprimir(file) {
  const url = URL.createObjectURL(file);
  try {
    const im = new Image(); await new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = url; });
    const k = Math.min(1, 1600 / Math.max(im.naturalWidth, im.naturalHeight));
    const c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    c.getContext('2d').drawImage(im, 0, 0, c.width, c.height);
    return await new Promise((r) => c.toBlob(r, 'image/jpeg', 0.82));
  } finally { URL.revokeObjectURL(url); }
}

/* En computadora no hay cámara para fotos: solo se adjuntan archivos (también se pueden arrastrar a la tarjeta) */
const esPC = () => { try { return matchMedia('(hover:hover) and (pointer:fine)').matches; } catch (e) { return false; } };
function soltarAqui(el, fn) {
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('drop'); });
  el.addEventListener('dragleave', () => el.classList.remove('drop'));
  el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('drop');
    const fs = [...(e.dataTransfer && e.dataTransfer.files || [])].filter((f) => /^image\//.test(f.type)); if (fs.length) fn(fs); });
}

/* ---------- Tarjeta: Fotos de documentos (en Resumen) ---------- */
function fotosCard() {
  const clave = (typeof famClave === 'function' ? famClave() : S.d.clave_estudio) || '';
  const card = h('div', { class: 'card extra' }, h('h3', {}, 'Fotos de documentos'));
  if (famModo()) card.append(h('p', { class: 'nota' }, 'Estudio familiar: las fotos se toman una sola vez y se envían en el estudio de cada uno de los ' + S.d.alumnos.length + ' alumnos.'));
  if (!clave) { card.append(h('p', { class: 'nota' }, 'Captura primero la clave del estudio (sección Estudiante) para poder agregar fotos.')); return card; }
  const sel = h('select', { id: 'f_tipo', 'aria-label': 'Tipo de documento' }, TIPOS_DOC.map((t) => h('option', { value: t }, t)));
  const inp = h('input', { type: 'file', accept: 'image/*', multiple: 'multiple', style: 'display:none' }), cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none' });
  const est = h('p', { class: 'nota', role: 'status' }, '');
  const grid = h('div', { class: 'fotos' });
  const pintar = async () => {
    const L = (await FDB.deClave(clave)).filter((f) => !f.casa);
    grid.replaceChildren(...L.map((f) => {
      const u = URL.createObjectURL(f.blob);
      return h('div', { class: 'foto' }, h('img', { src: u, alt: f.tipo }), h('span', {}, f.tipo),
        h('button', { 'aria-label': 'Quitar foto', onclick: async () => { await FDB.quitar(f.id); pintar(); } }, '×'));
    }));
    est.textContent = L.length ? L.length + (L.length === 1 ? ' foto guardada' : ' fotos guardadas') + ' en este dispositivo.' : 'Aún no hay fotos para este estudio.';
    const cl = String(S.d.hermanos_claves || '').split(',').map(x => x.trim()).filter(Boolean);
    if (cl.length) { let n = 0, de = ''; for (const k of cl) { const f = (await FDB.deClave(k)).filter((x) => !x.casa); if (f.length) { n += f.length; de = de || k; } }
      if (n) est.textContent += ' Los documentos de la familia ya se fotografiaron en el estudio ' + de + ' (hermano): no es necesario tomarlos otra vez.'; }
  };
  const guarda = async (fs) => {
    if (!fs.length) return;
    est.textContent = 'Guardando ' + (fs.length === 1 ? 'foto' : fs.length + ' fotos') + '…';
    for (const f of fs) { try { await FDB.agregar({ clave, tipo: sel.value, fecha: Date.now(), blob: await comprimir(f) }); } catch (e) { est.textContent = 'No se pudo guardar una foto.'; } }
    pintar();
  };
  const toma = (x) => () => { const fs = [...x.files]; x.value = ''; guarda(fs); };
  inp.addEventListener('change', toma(inp)); cam.addEventListener('change', toma(cam));
  soltarAqui(card, guarda);
  card.append(h('div', { class: 'campo' }, h('label', { for: 'f_tipo' }, 'Tipo de documento'), sel),
    h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap;justify-content:flex-start' },
      esPC() ? null : h('button', { class: 'sec', onclick: () => cam.click() }, '📷 Tomar foto'),
      h('button', { class: 'sec', onclick: () => inp.click() }, '📎 Adjuntar fotos recibidas (correo o WhatsApp)')),
    h('p', { class: 'nota' }, esPC() ? 'Elige las fotos guardadas en la computadora o arrástralas a este recuadro. Primero selecciona el tipo de documento.'
      : 'Si la familia mandó las fotos por correo o WhatsApp, guárdalas en el teléfono y adjúntalas aquí. Primero selecciona el tipo de documento.'),
    inp, cam, grid, est);
  pintar();
  return card;
}

/* ---------- Envío a Google Drive ---------- */
const LSD = DEV ? 'insede-dev-envios' : 'insede-drive-envios', LST = 'insede-drive-codigo';
const envios = () => { try { return JSON.parse(localStorage.getItem(LSD)) || {}; } catch (e) { return {}; } };
const b64d = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
const urlDrive = () => ((window.INSEDE_CFG || {}).driveUrl || '').trim();

async function postDrive(cuerpo) {
  const r = await fetch(urlDrive(), { method: 'POST', body: JSON.stringify(cuerpo) });   // text/plain: sin preflight
  const j = await r.json();
  if (!j.ok) throw new Error(j.error === 'codigo' ? 'El código de acceso no es correcto.' : (j.error || 'Error en Drive'));
  return j;
}

async function enviarDrive(rec, avisar) {
  const token = localStorage.getItem(LST) || '';
  if (!urlDrive()) throw new Error('Falta configurar la dirección de Drive (config.js).');
  if (!token) throw new Error('Captura el código de acceso de Drive.');
  if (!navigator.onLine) throw new Error('Sin conexión a internet. Intenta cuando tengas señal.');
  const m = modelo(rec.d, rec.fecha), nom = (rec.nombre || '').trim();
  m.fotosCasa = rec.d.fotos_req === 'No' ? [] : await fotosCasaPDF(rec.fotos || rec.clave);   // el colegio puede no pedir fotografías   // fotos de la vivienda de ese estudio (aunque ya se esté capturando otro)
  const base = { token, colegio: rec.d.colegio || 'Sin colegio', clave: rec.clave, nombre: nom, fecha_aplicacion: rec.d.fecha_aplicacion || '', ts: rec.ts || rec.d.clave_ts || '' };
  const archivos = [
    { archivo: 'Estudio_' + rec.clave + '.pdf', mime: 'application/pdf', blob: await pdf(m) },
    { archivo: 'Estudio_' + rec.clave + '.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', blob: xlsx(m) },
    datosArchivo(rec, m),   // copia de los datos capturados, para que la oficina pueda corregir el estudio
  ];
  const fotos = await FDB.deClave(rec.fotos || rec.clave), cuenta = {};   // estudio familiar: las mismas fotos van en el estudio de cada hermano
  fotos.forEach((f) => { cuenta[f.tipo] = (cuenta[f.tipo] || 0) + 1; archivos.push({ archivo: f.tipo + ' ' + cuenta[f.tipo] + '.jpg', mime: 'image/jpeg', blob: f.blob, sub: 'Documentos' }); });
  /* Con el PDF va el dictamen: si el de los datos y el de la trabajadora social no coinciden, la oficina recibe un aviso para revisarlo */
  const va = m.va || {}, revision = { difiere: !!va.difiere, dictamen_ts: (va.ts || {}).dictamen || '', dictamen_analisis: va.dictamen || '',
    conclusion_ts: (window.redaccion ? redaccion(rec.d.o_cl || '') : String(rec.d.o_cl || '').trim()), situacion_ts: rec.d.o_se || '', razon: va.razon || '' };
  let url = '';
  for (let i = 0; i < archivos.length; i++) {
    const a = archivos[i]; avisar('Enviando ' + (i + 1) + ' de ' + archivos.length + '…');
    const j = await postDrive({ ...base, archivo: a.archivo, mime: a.mime, sub: a.sub || '', b64: await b64d(a.blob), ...(i === 0 ? { revision } : {}) });
    url = j.carpeta || url;
  }
  const E = envios(); E[rec.clave] = { fecha: new Date().toISOString(), guardado: rec.fecha, n: archivos.length, url };
  localStorage.setItem(LSD, JSON.stringify(E));
}

function driveCard() {
  const card = h('div', { class: 'card extra' }, h('h3', {}, 'Google Drive'));
  if (!urlDrive()) { card.append(h('p', { class: 'nota' }, 'Drive aún no está configurado en esta app (falta la dirección en config.js).')); return card; }
  const cod = h('input', { id: 'd_cod', type: 'password', autocomplete: 'off', placeholder: 'Código que te dio INSEDE' });
  cod.value = localStorage.getItem(LST) || '';
  const est = h('p', { class: 'nota', role: 'status' }, '');
  const prueba = h('button', { class: 'lnk2', onclick: async () => {
    localStorage.setItem(LST, cod.value.trim()); est.className = 'nota'; est.textContent = 'Probando conexión…';
    try { await postDrive({ token: cod.value.trim(), prueba: true }); est.className = 'nota ok'; est.textContent = 'Conexión con Drive correcta ✓'; }
    catch (e) { est.className = 'nota mal'; est.textContent = navigator.onLine ? (e.message || 'No se pudo conectar.') : 'Sin conexión a internet.'; }
  } }, 'Guardar y probar');
  cod.addEventListener('change', () => localStorage.setItem(LST, cod.value.trim()));
  card.append(h('div', { class: 'campo' }, h('label', { for: 'd_cod' }, 'Código de acceso de Drive'), cod), prueba, est);

  const L = leerE(), E = envios();
  if (!L.length) { card.append(h('p', { class: 'nota' }, 'Guarda un estudio para poder enviarlo a Drive.')); return card; }
  card.append(h('h4', { class: 'sub2' }, 'Estudios guardados'));
  const pend = L.filter(x => { const e = E[x.clave]; return !(e && e.guardado === x.fecha); });
  if (pend.length > 1) { const st = h('small', {}, ''), b = h('button', { class: 'sec add', onclick: async () => {
      b.disabled = true; let ok = 0;
      for (const x of pend) { try { await enviarDrive(x, (t) => { st.textContent = x.clave + ': ' + t; }); ok++; } catch (err) { st.className = 'neg'; st.textContent = x.clave + ': ' + (err.message || 'No se pudo enviar.'); b.disabled = false; return; } }
      render(); } }, 'Enviar los ' + pend.length + ' pendientes a Drive');
    card.append(b, st); }
  L.slice().reverse().forEach((x) => {
    const e = E[x.clave], al = e && e.guardado === x.fecha;
    const st = h('small', { class: al ? 'ok' : '' }, al ? 'En Drive ✓ ' + fechaL(new Date(e.fecha)) : e ? 'Cambió desde el último envío' : 'Pendiente de enviar');
    const b = h('button', { class: 'lnk2', onclick: async () => {
      b.disabled = true;
      try { await enviarDrive(x, (t) => { st.className = ''; st.textContent = t; }); st.className = 'ok'; st.textContent = 'En Drive ✓ ' + fechaL(new Date()); b.textContent = 'Reenviar'; }
      catch (err) { st.className = 'neg'; st.textContent = err.message || 'No se pudo enviar.'; }
      b.disabled = false;
    } }, al ? 'Reenviar' : 'Enviar a Drive');
    card.append(h('div', { class: 'est' }, h('span', {}, h('b', {}, x.clave), ' ' + (x.nombre || ''), h('small', {}, x.d.colegio || 'Sin colegio'), st), b));
  });
  return card;
}

/* ---------- Estudios asignados por administración ---------- */
/* Estudios asignados: 1) clave de la TS, 2) colegio, 3) cargar y elegir. Si es familia, se cargan todos los hermanos juntos */
window.ASG = { lista: null, ts: '' };
/* Borradores por estudio: la TS puede cambiar entre sus estudios asignados sin perder lo capturado */
const LSB = DEV ? 'insede-dev-borradores' : 'insede-borradores';
const borradores = () => { try { return JSON.parse(localStorage.getItem(LSB) || '{}'); } catch (x) { return {}; } };
const clavesDe = (st) => st && st.d ? [st.d.clave_estudio, ...((st.d.alumnos || []).map(a => a.clave_estudio))].filter(Boolean) : [];
function guardaBorrador() { if (!S.d.clave_asignada || !S.d.clave_estudio) return; const B = borradores(); clavesDe(S).forEach(c => B[c] = S); try { localStorage.setItem(LSB, JSON.stringify(B)); } catch (x) {} }
function quitaBorradores(cl) { const B = borradores(); cl.forEach(c => delete B[c]); try { localStorage.setItem(LSB, JSON.stringify(B)); } catch (x) {} }
async function cargarAsignado(e, todos) {
  if (window.AE) AE.hecho = null;
  ASG.ver = false;
  if (S.d.clave_asignada && clavesDe(S).includes(e.clave)) { completaDeOficina(e, todos); save(); render(); return; }   // ya es el estudio abierto
  if (!S.d.clave_asignada && S.d.nombre && !confirm('Se llenarán los datos del estudio ' + e.clave + '. ¿Continuar?')) return;
  guardaBorrador();
  { const B = borradores(); if (B[e.clave]) { S = B[e.clave]; if (e.devuelto) S.d.devuelto = e.devuelto; if (e.fotos && !S.d.fotos_el) S.d.fotos_req = e.fotos; completaDeOficina(e, todos); save(); go(0); return; } }   // continúa donde se quedó
  if (e.devuelto && await recuperarDevuelto(e)) return;   // la oficina lo devolvió: se descarga lo que ya se había capturado
  if (S.d.clave_asignada) { S = nuevo(); }   // estudio nuevo: empieza en limpio
  Object.assign(S.d, { clave_asignada: true, clave_estudio: e.clave, colegio: e.colegio, colegio_sel: e.colegio, nivel: e.nivel_cursara || e.nivel || S.d.nivel, nivel_actual: e.nivel || '', grado: e.grado_cursara || S.d.grado, ciclo: e.ciclo || S.d.ciclo,
    nombre: nomP([e.alumno, e.apellidos].join(' ').replace(/\s+/g, ' ').trim()), curp: e.curp || S.d.curp || '', domicilio: e.domicilio || S.d.domicilio, num_ext: e.num_ext || S.d.num_ext || '', num_int: e.num_int || S.d.num_int || '', fracc: e.fracc || S.d.fracc || '', cruce: e.cruce || S.d.cruce || '', fotos_req: e.fotos || 'Sí', correo: e.correo || S.d.correo || '', padres_juntos: e.padres_juntos || S.d.padres_juntos || '', ambos_trabajan: e.ambos_trabajan || S.d.ambos_trabajan || '',
    p_nombre: e.p_nombre ? nomP(e.p_nombre) : S.d.p_nombre, p_tel: String(e.p_tel || S.d.p_tel || ''), m_nombre: e.m_nombre ? nomP(e.m_nombre) : S.d.m_nombre, m_tel: String(e.m_tel || S.d.m_tel || ''), cruce1: undefined, cruce2: undefined, colonia: e.colonia || S.d.colonia || '', cp: String(e.cp || S.d.cp || ''), municipio: e.municipio || S.d.municipio || '', telefono: String(e.telefono || '').replace(/\D/g, '').slice(-10) || S.d.telefono });
  delete S.d.manual;
  if (/^Nueva$/i.test(e.beca)) S.d.beca = 'Nueva'; else if (/^Refrendo en un \d+%$/.test(e.beca || '')) S.d.beca = e.beca;   // refrendo con su % de beca actual
  S.d.familia = e.familia || ''; S.d.hermanos_claves = e.hermanos || '';
  const sibs = e.familia ? [e, ...todos.filter(x => x !== e && x.familia === e.familia)] : [e];
  if (sibs.length > 1) {   // hermanos asignados a esta TS: se capturan juntos en un estudio familiar
    const alu = (x) => ({ clave_asignada: true, clave_estudio: x.clave, nivel: x.nivel_cursara || x.nivel || '', nivel_actual: x.nivel || '', grado: x.grado_cursara || '', nombre: nomP([x.alumno, x.apellidos].join(' ').replace(/\s+/g, ' ').trim()), curp: x.curp || '', ...(/^Nueva$/i.test(x.beca) ? { beca: 'Nueva' } : /^Refrendo en un \d+%$/.test(x.beca || '') ? { beca: x.beca } : {}) });
    Object.keys(S.d).forEach(k => { if (esPK(k)) delete S.d[k]; });
    S.d.alumnos = sibs.map(alu); S.d.ai = 0; Object.assign(S.d, S.d.alumnos[0]);
    S.d.fam = (S.d.fam || []).filter(f => f.p !== 'Solicitante'); if (!S.d.fam.length) S.d.fam.push({});
    const todas = String(e.hermanos || '').split(',').map(x => x.trim()).filter(Boolean), aqui = sibs.map(x => x.clave);
    S.d.fam_faltan = todas.filter(c => !aqui.includes(c)).join(', '); if (!S.d.fam_faltan) delete S.d.fam_faltan;
    S.d.hermanos_claves = ''; save(); render(); return;
  }
  save();
  if (!autoHermano()) render();
}
/* Estudio ya empezado: lo que la oficina capturó o agregó después (CURP, domicilio, datos familiares…) llena SOLO los campos que
   la TS dejó vacíos. Nunca cambia ni borra lo que ella ya escribió. */
function completaDeOficina(e, todos) {
  const d = S.d, vacio = (v) => v === undefined || v === null || String(v).trim() === '';
  const pon = (k, v) => { if (vacio(d[k]) && !vacio(v)) d[k] = v; };
  const tel = String(e.telefono || '').replace(/\D/g, '').slice(-10);
  pon('domicilio', e.domicilio); pon('num_ext', e.num_ext); pon('num_int', e.num_int); pon('fracc', e.fracc);
  pon('colonia', e.colonia); pon('cp', String(e.cp || '')); pon('municipio', e.municipio); pon('telefono', tel); pon('correo', e.correo);
  if (vacio(d.cruce) && vacio(d.cruce1) && vacio(d.cruce2) && !vacio(e.cruce)) { d.cruce = e.cruce; delete d.cruce1; delete d.cruce2; }
  pon('padres_juntos', e.padres_juntos); pon('ambos_trabajan', e.ambos_trabajan);
  pon('p_nombre', e.p_nombre ? nomP(e.p_nombre) : ''); pon('p_tel', String(e.p_tel || '')); pon('m_nombre', e.m_nombre ? nomP(e.m_nombre) : ''); pon('m_tel', String(e.m_tel || ''));
  // CURP de cada alumno (en el estudio familiar, cada hermano tiene la suya)
  const lista = [e, ...(todos || []).filter(x => x !== e && e.familia && x.familia === e.familia)];
  if (Array.isArray(d.alumnos) && d.alumnos.length) {
    d.alumnos.forEach((a, i) => { const x = lista.find(y => y.clave === a.clave_estudio); if (x && vacio(a.curp) && !vacio(x.curp)) { a.curp = x.curp; if ((d.ai || 0) === i) pon('curp', x.curp); } });
  } else pon('curp', e.curp);
}
/* Fecha límite de entrega de la TS (5 días antes del colegio) y días que le quedan */
const MESES_TS = ['enero','febrero','marzo','abril','mayo','junio','julio','agosto','septiembre','octubre','noviembre','diciembre'];
const fLim = (f) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); return m ? (+m[3]) + ' de ' + MESES_TS[+m[2] - 1] + ' de ' + m[1] : ''; };
const diasA = (f) => { const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(f || ''); if (!m) return null; const t = new Date(); return Math.round((Date.UTC(+m[1], +m[2] - 1, +m[3]) - Date.UTC(t.getFullYear(), t.getMonth(), t.getDate())) / 864e5); };
const becaTxt = (b) => /^Refrendo/.test(b || '') ? ' · ' + String(b).replace('Refrendo en un ', 'Refrendo ') : /^Nueva$/i.test(b || '') ? ' · Beca nueva' : '';
const limTxt = (f) => { const d = diasA(f); if (d === null) return null; const c = d < 0 ? 'mal' : d <= 5 ? 'aviso' : '';
  return h('small', { class: 'lim ' + c, style: 'font-weight:600;color:' + (d < 0 ? '#b3261e' : d <= 5 ? '#a45a00' : 'inherit') }, 'Entregar a más tardar el ' + fLim(f) + ' · ' + (d < 0 ? 'vencido hace ' + (-d) + (d === -1 ? ' día' : ' días') : d === 0 ? 'vence hoy' : 'te quedan ' + d + (d === 1 ? ' día' : ' días'))); };
function asignadosCard() {
  const box = h('div', { class: 'campo extra' });
  if (!urlDrive()) return box;
  const ts = (S.d.clave_ts || '').trim();
  const est = h('p', { class: 'nota', role: 'status' }, '');
  const lista = (L) => {
    const nom = (x) => nomP([x.alumno, x.apellidos].join(' ').replace(/\s+/g, ' ').trim());
    const grupos = [], vistos = new Set();
    L.forEach(e => { if (vistos.has(e)) return; const g = e.familia ? L.filter(x => x.familia === e.familia) : [e]; g.forEach(x => vistos.add(x)); grupos.push(g); });
    if (!grupos.length) return h('p', { class: 'nota' }, 'No tienes estudios pendientes asignados.');
    grupos.sort((a, b) => (b[0].devuelto ? 1 : 0) - (a[0].devuelto ? 1 : 0) || String(a[0].fecha_limite_ts || '9').localeCompare(String(b[0].fecha_limite_ts || '9')));   // los devueltos por la oficina van primero
    const devT = (e) => e.devuelto ? h('small', { class: 'devt' }, '↩ Devuelto por la oficina para corregir: ' + String(e.devuelto).replace(/^[^·]*·\s*/, '')) : null;
    const urg = grupos.filter(g => { const d = diasA(g[0].fecha_limite_ts); return d !== null && d <= 5; });
    return h('div', { class: 'asg' }, urg.length ? h('div', { role: 'alert', style: 'background:#fff4e0;border:1px solid #f1c27d;color:#7a4300;border-radius:12px;padding:10px 12px;margin:6px 0;font-weight:600' },
        '⏰ ' + (urg.length > 1 ? 'Tienes ' + urg.length + ' estudios con entrega en 5 días o menos.' : 'Te quedan ' + Math.max(0, diasA(urg[0][0].fecha_limite_ts)) + ' días para entregar ' + urg[0][0].clave + '.')) : null,
      h('button', { class: 'sec add', style: 'margin:6px 0', onclick: () => mapaTS(L) }, '🗺 Mapa, agenda y ruta de mis visitas'),
      h('p', { class: 'nota' }, '2. Elige el estudio que vas a realizar (' + grupos.length + '). El colegio se llena solo:'),
      grupos.map(g => h('button', { class: 'asgb', onclick: () => cargarAsignado(g[0], L) },
        g.length > 1 ? [h('b', {}, 'Estudio familiar · ' + g.length + ' hermanos'), h('small', { class: 'asgc' }, g[0].colegio), ...g.map(x => h('small', {}, x.clave + ' · ' + nom(x) + ' · ' + (x.nivel || '') + becaTxt(x.beca))), limTxt(g[0].fecha_limite_ts), citaTxt(g[0].cita), devT(g[0])]
                     : [h('b', {}, g[0].clave + ' · ' + nom(g[0])), h('small', { class: 'asgc' }, g[0].colegio), h('small', {}, [g[0].nivel, g[0].nivel_cursara ? 'cursará ' + [g[0].nivel_cursara, g[0].grado_cursara].filter(Boolean).join(' ') : ''].filter(Boolean).join(' · ') + becaTxt(g[0].beca)), limTxt(g[0].fecha_limite_ts), devT(g[0])])));
  };
  if (ASG.lista && ASG.ts === ts) { box.append(lista(ASG.lista), h('button', { class: 'lnk2', onclick: () => { ASG.lista = null; render(); } }, '↻ Volver a consultar')); return box; }
  const btn = h('button', { class: 'sec add', style: 'margin:4px 0 0', onclick: async () => {
    const token = localStorage.getItem(LST) || '', ts = (S.d.clave_ts || '').trim();
    if (!ts) { est.className = 'nota mal'; est.textContent = 'Escribe primero tu clave de trabajadora social (paso 1).'; return; }
    if (!token) { est.className = 'nota mal'; est.textContent = 'Falta el código de acceso (Resumen → Google Drive).'; return; }
    if (!navigator.onLine) { est.className = 'nota mal'; est.textContent = 'Necesitas internet para consultar tus estudios.'; return; }
    est.className = 'nota'; est.textContent = 'Consultando…';
    try {
      const r = await fetch(urlDrive(), { method: 'POST', body: JSON.stringify({ accion: 'mis_estudios', token, ts, ses: (sesionTS() || {}).ses }) }), j = await r.json();
      if (!j.ok && (j.error === 'sesion' || j.error === 'codigo')) { cerrarSesion('Tu sesión ya no es válida. Vuelve a entrar con tu clave y contraseña.'); return; }
      if (!j.ok) throw new Error(j.error);
      Object.assign(ASG, { lista: j.estudios.filter(e => String(e.ts || ts).trim().toUpperCase() === ts.toUpperCase()), ts });
      render();
    } catch (err) { est.className = 'nota mal'; est.textContent = err.message || 'No se pudo consultar.'; }
  } }, '2. Cargar mis estudios asignados');
  box.append(btn, est);
  return box;
}

/* Estudio devuelto por la oficina: se descarga de Drive todo lo capturado (con las fotos de la vivienda) para corregirlo y volver a enviarlo */
async function recuperarDevuelto(e) {
  const token = localStorage.getItem(LST) || '', ses = (sesionTS() || {}).ses;
  if (!navigator.onLine) { alert('Necesitas internet para descargar el estudio ' + e.clave + ' que te devolvió la oficina.'); return true; }
  try {
    const j = await postDrive({ accion: 'datos_ts', token, ses, clave: e.clave, colegio: e.colegio }), r = j.rec || {};
    if (S.d.clave_asignada || S.d.nombre) guardaBorrador();
    S = { ...nuevo(), d: JSON.parse(JSON.stringify(r.d || {})), step: 0 }; S.d.fam = S.d.fam || [{}]; S.d.devuelto = e.devuelto; if (e.fotos && !S.d.fotos_el) S.d.fotos_req = e.fotos;
    const cf = r.fotos || r.clave || e.clave, ya = (await FDB.deClave(cf)).filter((f) => f.casa);
    if (!ya.length) for (const f of r.fotosCasa || []) { try { await FDB.agregar({ clave: cf, casa: true, tipo: 'Vivienda', fecha: Date.now(), blob: new Blob([b64u8(f.b64)], { type: 'image/jpeg' }) }); } catch (x) {} }
    save(); guardaBorrador(); go(0); return true;
  } catch (err) {
    if (/sesion/.test(err.message)) { cerrarSesion('Tu sesión ya no es válida. Vuelve a entrar con tu clave y contraseña.'); return true; }
    alert('No se pudo descargar el estudio devuelto (' + (err.message || 'error') + '). Se abrirá en blanco con los datos de la oficina.'); return false;
  }
}

/* Hermanos en el mismo colegio: si ya se guardó en este dispositivo el estudio de un hermano, copia la información general de la familia */
const sinAcento = (t) => String(t || '').normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().replace(/\s+/g, ' ').trim();
function hermanoGuardado() {
  const cl = String(S.d.hermanos_claves || '').split(',').map(x => x.trim()).filter(Boolean);
  if (!cl.length) return null;
  return leerE().filter(x => cl.includes(x.clave)).sort((a, b) => String(b.fecha).localeCompare(String(a.fecha)))[0] || null;
}
function autoHermano() {
  const src = hermanoGuardado(); if (!src || S.d.hermano_ok) return false;
  S.d.hermano_es = 'Sí'; S.d.hermano_de = src.clave + (src.nombre ? ' · ' + src.nombre : '');
  const yo = sinAcento(S.d.nombre), hs = hermanosDe(src), m = hs.find(n => sinAcento(n) === yo) || hs.find(n => yo && (sinAcento(n).startsWith(yo.split(' ')[0]) && sinAcento(n).split(' ')[0] === yo.split(' ')[0]));
  if (m) S.d.hermano_sol = m; else delete S.d.hermano_sol;
  copiarFamilia(); return true;
}
function familiaNota() {
  if (window.famModo && famModo()) return null;
  const cl = String(S.d.hermanos_claves || '').split(',').map(x => x.trim()).filter(Boolean);
  if (!cl.length) return null;
  const src = hermanoGuardado();
  return h('div', { class: 'card', style: 'margin:8px 0 0;background:var(--bg)' },
    h('b', {}, 'Tiene ' + cl.length + (cl.length === 1 ? ' hermano' : ' hermanos') + ' en este colegio: '), cl.join(', '),
    h('p', { class: 'nota', style: 'margin:6px 0 0' }, src ? 'La información general de la familia se copió del estudio ' + src.clave + '. Solo captura lo particular de este alumno: grado, enfermedades, actividades extraescolares y observaciones.'
      : 'Cuando guardes el estudio de uno de sus hermanos, al cargar los demás se llenará sola la información general de la familia. Solo tendrás que capturar lo particular de cada alumno.'));
}

/* ---------- Los estudios se realizan con internet: se envían a Drive al guardar ---------- */
window.AE = { e: '', m: '' };
window.pendEnvio = (claves) => { if (!urlDrive()) return false; const L = leerE(), E = envios(); return claves.filter(Boolean).some(c => { const x = L.find(y => y.clave === c), e = E[c]; return x && !(e && e.guardado === x.fecha); }); };
window.autoEnviar = async (recs) => {
  if (!urlDrive() || !recs.length) return;
  const fin = (e, m) => { AE.e = e; AE.m = m; if (PASOS[S.step].id === 'res') render(); };
  if (!localStorage.getItem(LST)) return fin('error', 'Falta el código de acceso de Drive (abajo, en Google Drive). Captúralo y toca «Enviar a Drive».');
  if (!navigator.onLine) return fin('error', 'Sin internet: el estudio quedó guardado en este dispositivo y se enviará solo a la oficina en cuanto vuelva la conexión.');
  for (let i = 0; i < recs.length; i++) {
    try { await enviarDrive(recs[i], (t) => fin('enviando', (recs.length > 1 ? 'Estudio ' + (i + 1) + ' de ' + recs.length + ' (' + recs[i].clave + '): ' : '') + t)); }
    catch (err) { const m = err.message || 'No se pudo enviar.'; return fin('error', /reasignado/.test(m) ? m : recs[i].clave + ': ' + m + ' Toca «Enviar a Drive» para reintentar.'); }
  }
  /* Estudio terminado: se quita de sus estudios asignados y la app vuelve al inicio, lista para el siguiente */
  const cl = recs.map(r => r.clave);
  quitaBorradores(cl);
  if (ASG.lista) ASG.lista = ASG.lista.filter(e => !cl.includes(e.clave));
  AE.e = ''; AE.m = ''; AE.hecho = { claves: cl, cuando: new Date().toISOString() };
  S = nuevo(); save(); go(0);
};
/* Aviso en el inicio después de terminar un estudio */
function terminadoCard() {
  if (!AE.hecho) return null;
  const n = AE.hecho.claves.length;
  return h('div', { class: 'card okbox', role: 'status' },
    h('b', { class: 'ok' }, n > 1 ? '✓ Los ' + n + ' estudios (' + AE.hecho.claves.join(', ') + ') se terminaron y se enviaron a la oficina.' : '✓ El estudio ' + AE.hecho.claves[0] + ' se terminó y se envió a la oficina.'),
    h('p', { class: 'nota', style: 'margin:6px 0 0' }, (n > 1 ? 'Se quitaron' : 'Se quitó') + ' de tus estudios asignados. Elige abajo el siguiente estudio que vas a realizar.'),
    h('button', { class: 'lnk2', onclick: () => { AE.hecho = null; render(); } }, 'Entendido'));
}
function aviso() { let b = document.getElementById('sinred'); if (!b) { b = h('div', { id: 'sinred', role: 'alert' }, 'Sin internet. Puedes seguir capturando: al guardar, el estudio se queda en este dispositivo y se envía solo a la oficina cuando vuelva la conexión.'); document.body.prepend(b); } b.hidden = navigator.onLine; }
window.addEventListener('online', aviso); window.addEventListener('offline', aviso); window.addEventListener('load', aviso);
/* Sin internet el estudio queda guardado en el dispositivo; en cuanto vuelve la conexión se envía solo a la oficina */
async function enviarPendientes() {
  if (enviarPendientes.v || OFI || !navigator.onLine || !urlDrive() || !localStorage.getItem(LST) || !(window.sesionTS && sesionTS())) return;
  const L = leerE(), E = envios(), pend = L.filter(x => { const e = E[x.clave]; return !(e && e.guardado === x.fecha); });
  if (!pend.length) return;
  enviarPendientes.v = 1;
  const bar = (t, ok) => { let b = document.getElementById('pendbar'); if (!b) { b = h('div', { id: 'pendbar', role: 'status' }); document.body.prepend(b); }
    b.style.cssText = 'position:sticky;top:0;z-index:60;padding:10px 14px;font-weight:600;font-size:14px;' + (ok === false ? 'background:#fdecec;color:#8a1f1f' : ok ? 'background:#e6f6ec;color:#14532d' : 'background:#e8f3fb;color:#0b3a5a'); b.textContent = t;
    if (ok) setTimeout(() => b.remove(), 8000); };
  const hechos = [];
  for (let i = 0; i < pend.length; i++) {
    const x = pend[i];
    try { bar('Se recuperó la conexión: enviando ' + (pend.length > 1 ? 'el estudio ' + (i + 1) + ' de ' + pend.length + ' (' + x.clave + ')' : 'el estudio ' + x.clave) + ' a la oficina…'); await enviarDrive(x, () => {}); hechos.push(x.clave); }
    catch (err) { bar('No se pudo enviar ' + x.clave + ': ' + (err.message || 'error') + ' Se volverá a intentar al reconectar, o toca «Enviar a Drive» en Resumen.', false); break; }
  }
  if (hechos.length) { quitaBorradores(hechos); if (ASG.lista) ASG.lista = ASG.lista.filter(e => !hechos.includes(e.clave));
    if (hechos.length === pend.length) bar('✓ ' + (hechos.length > 1 ? 'Se enviaron ' + hechos.length + ' estudios guardados sin conexión.' : 'Se envió el estudio ' + hechos[0] + ', que estaba guardado sin conexión.'), true);
    try { render(); } catch (e) {} }
  enviarPendientes.v = 0;
}
window.addEventListener('online', () => setTimeout(enviarPendientes, 1500));
window.addEventListener('load', () => setTimeout(enviarPendientes, 3000));

/* ---------- Acceso de la trabajadora social: clave + contraseña (si no tiene una propia, es su misma clave) ---------- */
const LSS = 'insede-ts-sesion';
window.sesionTS = () => { try { return JSON.parse(localStorage.getItem(LSS) || 'null'); } catch (e) { return null; } };
/* Al cerrar sesión se descarta el estudio abierto y los borradores que no se guardaron como terminados, para evitar errores en la siguiente sesión */
function cerrarSesion(msg) { localStorage.removeItem(LSS); localStorage.removeItem(LST); if (window.ASG) { ASG.lista = null; ASG.ver = false; }
  try { localStorage.removeItem(LSB); } catch (x) {} S = nuevo(); save(); pantallaLogin(msg); }
function tsBox() {
  const se = sesionTS();
  return h('div', { class: 'campo' }, h('label', {}, '1. Trabajadora social'),
    h('div', { class: 'tsb' }, h('span', {}, h('b', {}, se.ts), ' · ' + (se.nombre || '')),
      h('button', { class: 'lnk', onclick: () => { if (confirm(S.d.clave_estudio ? '¿Cerrar sesión? Se borrará lo que llevas capturado de los estudios que no has guardado como terminados (' + (clavesDe(S).concat(Object.keys(borradores())).filter((c, i, x) => c && x.indexOf(c) === i).join(', ')) + ').' : '¿Cerrar sesión?')) cerrarSesion(); } }, 'Cerrar sesión')));
}
function pantallaLogin(msg) {
  if (!urlDrive() || document.getElementById('loginTS')) return;
  const cl = h('input', { id: 'lg_ts', type: 'text', autocomplete: 'username', autocapitalize: 'characters', placeholder: 'Ejemplo: TS03', value: '' }),
    pw = h('input', { id: 'lg_pw', type: 'password', autocomplete: 'current-password', placeholder: 'Contraseña' }),
    m = h('p', { class: msg ? 'nota mal' : 'nota', role: 'status' }, msg || '');
  const entrar = async () => {
    const ts = cl.value.trim().toUpperCase(), pass = pw.value;
    if (!ts || !pass) { m.className = 'nota mal'; m.textContent = 'Escribe tu clave y tu contraseña.'; return; }
    if (!navigator.onLine) { m.className = 'nota mal'; m.textContent = 'Necesitas internet para entrar.'; return; }
    m.className = 'nota'; m.textContent = 'Verificando…'; b.disabled = true;
    try {
      const r = await fetch(urlDrive(), { method: 'POST', body: JSON.stringify({ accion: 'login_ts', ts, pass }) }), j = await r.json();
      if (!j.ok) throw new Error(j.error || 'No se pudo entrar.');
      localStorage.setItem(LST, j.token); localStorage.setItem(LSS, JSON.stringify({ ts: j.ts, nombre: j.nombre, ses: j.ses }));
      if (window.ASG) ASG.lista = null; S.d.clave_ts = j.ts; save(); ov.remove(); render();
    } catch (err) { m.className = 'nota mal'; m.textContent = err.message || 'No se pudo entrar.'; b.disabled = false; }
  };
  const b = h('button', { class: 'sec add', style: 'width:100%', onclick: entrar }, 'Entrar');
  [cl, pw].forEach(i => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') entrar(); }));
  const lg0 = document.querySelector('header .logo svg'), lg = lg0 ? lg0.cloneNode(true) : null; if (lg) { lg.setAttribute('height', '56'); lg.style.cssText = 'height:56px;width:auto;display:block'; }
  const ov = h('div', { id: 'loginTS', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'lg_t' },
    h('div', { class: 'lbox' }, lg, h('h2', { id: 'lg_t' }, 'Estudio socioeconómico'),
      h('p', { class: 'nota' }, 'Entra con tu clave de trabajadora social y tu contraseña.'),
      h('label', { for: 'lg_ts' }, 'Clave de trabajadora social'), cl, h('label', { for: 'lg_pw' }, 'Contraseña'), pw, b, m,
      h('p', { class: 'nota', style: 'margin-top:12px' }, '¿Olvidaste tu contraseña? Pídele a la oficina de INSEDE que te la restablezca.'),
      h('button', { class: 'lnk', style: 'margin-top:18px;font-size:12px;opacity:.6', onclick: () => { ov.remove(); devLogin(); } }, 'Modo desarrollador')));
  document.body.append(ov); setTimeout(() => cl.focus(), 50);
}
window.addEventListener('load', () => { if (OFI) return; if (DEV) { devBarra(); return; } if (/[?&]dev=1\b/.test(location.search)) { devLogin(); return; } if (!sesionTS()) pantallaLogin(); });

/* ---------- Respaldo de borradores ----------
   Copia de solo lectura para que el desarrollador revise los estudios en captura. Va en segundo plano:
   no cambia nada de lo capturado, y si no hay internet o falla, se intenta después. */
const LSR = 'insede-respaldo-huella';
let respT = null, respAndando = false;
const huella = (t) => { let x = 5381; for (let i = 0; i < t.length; i++) x = ((x << 5) + x + t.charCodeAt(i)) | 0; return (x >>> 0).toString(36) + '.' + t.length; };
window.respaldoLuego = (ms) => { if (OFI || DEV) return; clearTimeout(respT); respT = setTimeout(respaldar, ms == null ? 45000 : ms); };
async function respaldar() {
  if (OFI || DEV || respAndando || !navigator.onLine || !urlDrive()) return;
  const se = sesionTS(), token = localStorage.getItem(LST); if (!se || !se.ses || !token) return;
  respAndando = true;
  try {
    const todos = {}; Object.entries(borradores()).forEach(([c, st]) => { if (st && st.d && st.d.clave_estudio === c) todos[c] = st; });
    if (S && S.d && S.d.clave_asignada && S.d.clave_estudio) todos[S.d.clave_estudio] = S;
    let H = {}; try { H = JSON.parse(localStorage.getItem(LSR) || '{}'); } catch (x) {}
    for (const [cl, st] of Object.entries(todos)) {
      const txt = JSON.stringify(st, (k, v) => typeof v === 'string' && v.length > 40000 ? '[archivo omitido: ' + Math.round(v.length / 1024) + ' KB]' : v), hu = huella(txt);
      if (H[cl] === hu) continue;
      const r = await fetch(urlDrive(), { method: 'POST', body: JSON.stringify({ accion: 'borrador', token, ses: se.ses, clave: cl, colegio: st.d.colegio || '', alumno: st.d.nombre || '', paso: st.step || 0, estado: txt }) });
      const j = await r.json(); if (!j.ok) break;
      H[cl] = hu; try { localStorage.setItem(LSR, JSON.stringify(H)); } catch (x) {}
    }
  } catch (x) {} finally { respAndando = false; }
}
window.addEventListener('load', () => respaldoLuego(8000));
window.addEventListener('online', () => respaldoLuego(5000));
document.addEventListener('visibilitychange', () => { if (document.visibilityState === 'hidden' && respT) { clearTimeout(respT); respT = null; respaldar(); } });

/* ---------- Pantallas del modo desarrollador ---------- */
function devLogin(msg) {
  if (document.getElementById('devLogin')) return;
  const us = h('input', { id: 'dv_us', type: 'text', autocomplete: 'username', placeholder: 'Usuario de Oficina' }),
    pw = h('input', { id: 'dv_pw', type: 'password', autocomplete: 'current-password', placeholder: 'Contraseña de desarrollador' }),
    m = h('p', { class: msg ? 'nota mal' : 'nota', role: 'status' }, msg || '');
  const salir = () => { location.replace(location.pathname); };
  const entrar = async () => {
    const usuario = us.value.trim(), token = pw.value;
    if (!usuario || !token) { m.className = 'nota mal'; m.textContent = 'Escribe tu usuario y tu contraseña de desarrollador.'; return; }
    if (!navigator.onLine) { m.className = 'nota mal'; m.textContent = 'Necesitas internet para entrar.'; return; }
    m.className = 'nota'; m.textContent = 'Verificando…'; b.disabled = true;
    try {
      const r = await fetch(urlDrive(), { method: 'POST', body: JSON.stringify({ accion: 'borradores', token, usuario }) }), j = await r.json();
      if (!j.ok) throw new Error(j.error === 'dev' ? 'Usuario o contraseña de desarrollador incorrectos.' : (j.error || 'No se pudo entrar.'));
      sessionStorage.setItem(LSDEV, JSON.stringify({ usuario, token })); location.replace(location.pathname + '?dev=1');
    } catch (err) { m.className = 'nota mal'; m.textContent = err.message || 'No se pudo entrar.'; b.disabled = false; }
  };
  const b = h('button', { class: 'sec add', style: 'width:100%', onclick: entrar }, 'Entrar al modo prueba');
  [us, pw].forEach(i => i.addEventListener('keydown', (e) => { if (e.key === 'Enter') entrar(); }));
  const ov = h('div', { id: 'devLogin', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dv_t' },
    h('div', { class: 'lbox' }, h('h2', { id: 'dv_t' }, 'Modo desarrollador'),
      h('p', { class: 'nota' }, 'Solo para pruebas. Puedes revisar copias de los estudios en captura; nada se envía ni cambia lo que capturan las TS.'),
      h('label', { for: 'dv_us' }, 'Usuario de Oficina'), us, h('label', { for: 'dv_pw' }, 'Contraseña de desarrollador'), pw, b, m,
      h('button', { class: 'lnk', style: 'margin-top:12px', onclick: salir }, 'Cancelar')));
  document.body.append(ov); setTimeout(() => us.focus(), 50);
}
function devSalir() {
  if (!confirm('¿Salir del modo prueba? Se borra la copia de prueba de este dispositivo.')) return;
  try { sessionStorage.removeItem(LSDEV); localStorage.removeItem(LS); localStorage.removeItem(LSB); localStorage.removeItem(LSD); } catch (x) {}
  location.replace(location.pathname);
}
function devBarra() {
  const c = devCred() || {};
  document.body.classList.add('devmode');
  document.body.prepend(h('div', { id: 'devBar', role: 'status' },
    h('b', {}, 'MODO PRUEBA'), h('span', {}, ' · ' + (c.usuario || '') + ' · nada se envía'),
    h('span', { class: 'dvb' }, h('button', { onclick: devLista }, 'Borradores'), h('button', { onclick: devSalir }, 'Salir'))));
}
async function devAPI(accion, extra) {
  const c = devCred() || {};
  const r = await fetch(urlDrive(), { method: 'POST', body: JSON.stringify(Object.assign({ accion, token: c.token, usuario: c.usuario }, extra || {})) }), j = await r.json();
  if (!j.ok) throw new Error(j.error === 'dev' ? 'La sesión de desarrollador ya no es válida. Sal y vuelve a entrar.' : j.error === 'codigo' || j.error === 'usuario' ? 'La sesión de Oficina ya no es válida. Sal y vuelve a entrar.' : (j.error || 'Error del servidor'));
  return j;
}
async function devLista() {
  const viejo = document.getElementById('devList'); if (viejo) viejo.remove();
  const cuerpo = h('div', {}, h('p', { class: 'nota' }, 'Cargando…'));
  const ov = h('div', { id: 'devList', role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'dl_t' },
    h('div', { class: 'lbox', style: 'max-width:640px;text-align:left' },
      h('div', { style: 'display:flex;justify-content:space-between;align-items:center;gap:8px' }, h('h2', { id: 'dl_t', style: 'margin:0' }, 'Borradores de las TS'), h('button', { class: 'lnk', onclick: () => ov.remove() }, 'Cerrar')),
      h('p', { class: 'nota' }, 'Copias de solo lectura. Al abrir una, se carga en este dispositivo para revisarla; la de la TS no cambia.'), cuerpo));
  document.body.append(ov);
  try {
    const L = (await devAPI('borradores')).borradores || [];
    cuerpo.textContent = '';
    if (!L.length) { cuerpo.append(h('p', { class: 'nota' }, 'Todavía no hay copias. Aparecen cuando cada TS abre la app actualizada.')); return; }
    const pasos = (typeof PASOS !== 'undefined') ? PASOS : [];
    const grupos = {}; L.forEach(x => (grupos[x.ts || 'Sin TS'] = grupos[x.ts || 'Sin TS'] || []).push(x));
    Object.keys(grupos).sort().forEach(ts => {
      cuerpo.append(h('h3', { style: 'margin:14px 0 6px' }, ts));
      grupos[ts].forEach(x => {
        const pa = pasos[x.paso] ? (pasos[x.paso].t || pasos[x.paso].id || '') : '';
        cuerpo.append(h('div', { class: 'card', style: 'margin:0 0 8px;display:flex;justify-content:space-between;align-items:center;gap:10px' },
          h('div', {}, h('b', {}, x.clave), ' · ' + (x.alumno || ''), h('br'), h('small', {}, [x.colegio, x.estatus && 'Estatus: ' + x.estatus, 'Copia: ' + x.fecha, pa && 'Paso: ' + pa].filter(Boolean).join(' · '))),
          h('button', { class: 'sec', onclick: () => devAbrir(x.clave, ov) }, 'Abrir copia')));
      });
    });
  } catch (err) { cuerpo.textContent = ''; cuerpo.append(h('p', { class: 'nota mal' }, err.message)); }
}
async function devAbrir(clave, ov) {
  try {
    const st = JSON.parse((await devAPI('borrador_ver', { clave })).estado);
    if (!st || !st.d) throw new Error('La copia está vacía.');
    st.d.fam = st.d.fam || [{}]; S = st; save(); if (ov) ov.remove(); go(Math.min(S.step || 0, (typeof PASOS !== 'undefined' ? PASOS.length - 1 : 0)));
  } catch (err) { alert('No se pudo abrir: ' + err.message); }
}

/* ---------- Modificación en oficina ----------
   La app de Oficina abre esta app dentro de una ventana (?oficina=1) y le pasa los datos del estudio.
   Aquí se corrigen, se regeneran el PDF y el Excel y se reemplazan en Drive con la contraseña de Oficina. */
function datosArchivo(rec, m) {
  const fc = ((m && m.fotosCasa) || []).map(f => ({ tipo: f.tipo, w: f.w, h: f.h, b64: u8b64(f.bytes) }));
  return { archivo: 'Datos_' + rec.clave + '.json', mime: 'application/json', sub: 'Datos del sistema',
    blob: new Blob([JSON.stringify({ clave: rec.clave, nombre: rec.nombre || '', ts: rec.ts || '', fecha: rec.fecha, familia: rec.familia || '', fotos: rec.fotos || '', fotosCasa: fc, d: Object.assign({}, rec.d, { devuelto: undefined }) })], { type: 'application/json' }) };
}
let OFIC = null;
if (/[?&]oficina=1\b/.test(location.search)) {
  window.addEventListener('message', (e) => {
    if (e.origin !== location.origin || !e.data || e.data.tipo !== 'editar' || !e.data.rec) return;
    const r = e.data.rec;
    OFIC = { clave: r.clave, nombre: r.nombre || '', ts: r.ts || '', token: e.data.token || '', usuario: e.data.usuario || '', colegio: (r.d || {}).colegio || '', familia: r.familia || '', fotos: r.fotos || '', fotosCasa: r.fotosCasa || [] };
    S = { ...nuevo(), d: JSON.parse(JSON.stringify(r.d || {})), step: 0 }; S.d.fam = S.d.fam || [{}]; save(); ofiBarra(); render();
  });
  window.addEventListener('load', () => { try { parent.postMessage({ tipo: 'oficina_lista' }, location.origin); } catch (x) {} });
}
function ofiBarra() {
  const est = h('span', { id: 'ofiest', role: 'status' }, ''), avisar = (t) => { est.textContent = t; }, w = h('div', { class: 'ofiw', style: 'display:none' });
  const nb = h('div', { class: 'ofibar', id: 'ofibar' }, h('b', {}, 'Modo oficina · modificando ' + OFIC.clave + (OFIC.nombre ? ' · ' + OFIC.nombre : '')),
    h('button', { class: 'g', onclick: () => { w.replaceChildren(); w.style.display = 'none'; if (!bajoOK(w, () => { w.replaceChildren(); w.style.display = 'none'; ofiGuardar(avisar); })) { w.style.display = ''; w.className = 'ofiw'; return; } ofiGuardar(avisar); } }, 'Guardar cambios'),
    h('button', { class: 'c', onclick: () => { try { parent.postMessage({ tipo: 'oficina_cerrar' }, location.origin); } catch (x) {} } }, 'Cerrar sin guardar'), est, w);
  const b = document.getElementById('ofibar'); b ? b.replaceWith(nb) : document.body.prepend(nb);
}
async function ofiGuardar(avisar) {
  if (!OFIC || ofiGuardar.ocupado) return; ofiGuardar.ocupado = 1;
  const bar = (t) => { const e = document.getElementById('ofiest'); if (e) e.textContent = t; };
  const av = (t, c) => { avisar(t, c); bar(t); };
  try {
    if (!urlDrive()) throw new Error('Falta la dirección del servidor (config.js).');
    av('Generando el reporte…');
    const rec = { clave: OFIC.clave, nombre: (S.d.nombre || OFIC.nombre || '').trim(), ts: OFIC.ts, fecha: new Date().toISOString(), familia: OFIC.familia, fotos: OFIC.fotos, d: JSON.parse(JSON.stringify(S.d)) };
    const m = modelo(rec.d, rec.fecha), va = m.va || {};
    const revision = { difiere: !!va.difiere, dictamen_ts: (va.ts || {}).dictamen || '', dictamen_analisis: va.dictamen || '', situacion_ts: rec.d.o_se || '', razon: va.razon || '' };
    const A = [{ archivo: 'Estudio_' + rec.clave + '.pdf', mime: 'application/pdf', blob: await pdf(m) },
      { archivo: 'Estudio_' + rec.clave + '.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', blob: xlsx(m) }, datosArchivo(rec, m)];
    const base = { accion: 'subir_oficina', token: OFIC.token, usuario: OFIC.usuario, colegio: OFIC.colegio || 'Sin colegio', clave: rec.clave, nombre: rec.nombre };
    for (let i = 0; i < A.length; i++) { av('Guardando ' + (i + 1) + ' de ' + A.length + '…'); await postDrive({ ...base, archivo: A[i].archivo, mime: A[i].mime, sub: A[i].sub || '', b64: await b64d(A[i].blob), ...(i === 0 ? { revision } : {}) }); }
    av('Cambios guardados ✓ El reporte en Drive ya está actualizado.', 'pen');
    { const c = document.querySelector('#ofibar .c'); if (c) c.textContent = 'Cerrar'; }
    try { parent.postMessage({ tipo: 'oficina_ok', clave: rec.clave }, location.origin); } catch (x) {}
  } catch (e) { av('No se pudo guardar: ' + (e.message || e), 'errm'); }
  finally { ofiGuardar.ocupado = 0; }
}

/* ---------- Mapa, agenda y ruta de la TS ----------
   Muestra en un mapa los domicilios de sus estudios asignados (un pin por domicilio: los hermanos comparten pin),
   le deja agendar cada visita y arma la ruta por cercanía, sin importar colegio o familia. */
const DIAS_C = ['dom', 'lun', 'mar', 'mié', 'jue', 'vie', 'sáb'], MESES_C = ['ene', 'feb', 'mar', 'abr', 'may', 'jun', 'jul', 'ago', 'sep', 'oct', 'nov', 'dic'];
function citaFmt(c) { const m = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(c || ''); if (!m) return ''; const d = new Date(+m[1], +m[2] - 1, +m[3]); return DIAS_C[d.getDay()] + ' ' + (+m[3]) + ' ' + MESES_C[+m[2] - 1] + ', ' + m[4] + ':' + m[5]; }
function citaTxt(c) { const t = citaFmt(c); return t ? h('small', { style: 'color:var(--az);font-weight:700' }, '📅 Cita: ' + t) : null; }
function cargaLeaflet() {
  if (window.L && window.L.map) return Promise.resolve(window.L);
  if (cargaLeaflet.p) return cargaLeaflet.p;
  cargaLeaflet.p = new Promise((ok, no) => {
    const c = document.createElement('link'); c.rel = 'stylesheet'; c.href = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.css'; document.head.append(c);
    const sc = document.createElement('script'); sc.src = 'https://cdnjs.cloudflare.com/ajax/libs/leaflet/1.9.4/leaflet.min.js';
    sc.onload = () => ok(window.L); sc.onerror = () => { cargaLeaflet.p = null; no(new Error('No se pudo cargar el mapa. Revisa tu conexión a internet.')); }; document.head.append(sc);
  });
  return cargaLeaflet.p;
}
const kmEntre = (a, b) => { const R = 6371, r = Math.PI / 180, dl = (b.lat - a.lat) * r, dg = (b.lng - a.lng) * r, x = Math.sin(dl / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dg / 2) ** 2; return 2 * R * Math.asin(Math.sqrt(x)); };
/* Orden por cercanía: el más cercano primero y luego mejora 2-opt (sin cruces), suficiente para unas decenas de domicilios */
function ordenRuta(P, ini) {
  if (P.length < 2) return P.slice();
  const resto = P.slice(), R = []; let act = ini || null;
  if (!act) { R.push(resto.shift()); act = R[0]; }
  while (resto.length) { let m = 0, dm = Infinity; resto.forEach((p, i) => { const d = kmEntre(act, p); if (d < dm) { dm = d; m = i; } }); act = resto.splice(m, 1)[0]; R.push(act); }
  const largo = (A) => A.reduce((s, p, i) => s + (i ? kmEntre(A[i - 1], p) : ini ? kmEntre(ini, p) : 0), 0);
  let mejor = true, vueltas = 0;
  while (mejor && vueltas++ < 50) { mejor = false;
    for (let i = 0; i < R.length - 1; i++) for (let j = i + 1; j < R.length; j++) { const N = R.slice(0, i).concat(R.slice(i, j + 1).reverse(), R.slice(j + 1)); if (largo(N) + 1e-9 < largo(R)) { R.splice(0, R.length, ...N); mejor = true; } } }
  return R;
}
/* Google Maps recibe el domicilio escrito (lo ubica con precisión); solo si la oficina acomodó el pin a mano se mandan las coordenadas */
const gmDir = (pts, origen) => { const q = (p) => p.dir || (p.lat + ',' + p.lng), e = encodeURIComponent, o = origen || pts[0], rest = origen ? pts : pts.slice(1);
  if (!rest.length) return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&destination=' + e(q(o));
  return 'https://www.google.com/maps/dir/?api=1&travelmode=driving&origin=' + e(q(o)) + '&destination=' + e(q(rest[rest.length - 1])) + (rest.length > 1 ? '&waypoints=' + e(rest.slice(0, -1).map(q).join('|')) : ''); };
const domE = (e) => [e.domicilio, e.num_ext, e.num_int ? 'Int. ' + e.num_int : ''].filter(Boolean).join(' ');
const dirTxtE = (e) => e.ubicacion === 'Manual' ? '' : [[String(e.domicilio || '').replace(/\s*(\bint\.?|\binterior|\bdepto\.?|\bdpto\.?|#)\s*[\w-]+\s*$/i, ''), /^s\/?n$/i.test(e.num_ext || '') ? '' : e.num_ext].filter(Boolean).join(' '), e.fracc, e.colonia, e.cp ? 'C.P. ' + e.cp : '', e.municipio, 'México'].filter(x => String(x || '').trim()).join(', ');
async function agendarAPI(claves, cita) {
  const token = localStorage.getItem(LST) || '';
  const r = await fetch(urlDrive(), { method: 'POST', body: JSON.stringify({ accion: 'agendar', token, ses: (sesionTS() || {}).ses, claves, cita }) }), j = await r.json();
  if (!j.ok && (j.error === 'sesion' || j.error === 'codigo')) throw new Error('Tu sesión ya no es válida. Cierra sesión y vuelve a entrar.');
  if (!j.ok) throw new Error(j.error || 'No se pudo agendar');
}
const ahoraISO = () => { const t = new Date(), p = (n) => String(n).padStart(2, '0'); return t.getFullYear() + '-' + p(t.getMonth() + 1) + '-' + p(t.getDate()) + 'T' + p(t.getHours()) + ':' + p(t.getMinutes()); };
const hoyISO = () => { const t = new Date(), p = (n) => String(n).padStart(2, '0'); return t.getFullYear() + '-' + p(t.getMonth() + 1) + '-' + p(t.getDate()); };
/* Cada familia es una visita aparte, aunque viva en el mismo coto o colonia que otra (Google puede darles el mismo punto):
   los pines que caen en el mismo lugar se separan unos metros para que se vean y se agenden por separado */
function separaPins(P) {
  const vistos = {};
  P.forEach(p => { const c = p.lat.toFixed(4) + ',' + p.lng.toFixed(4), n = vistos[c] = (vistos[c] || 0) + 1;
    if (n > 1) { const a = (n - 1) * 2.4, r = 0.00012 * Math.ceil((n - 1) / 6); p.lat += r * Math.sin(a); p.lng += r * Math.cos(a); } });
}
async function mapaTS(L) {
  const nom = (x) => nomP([x.alumno, x.apellidos].join(' ').replace(/\s+/g, ' ').trim());
  /* un punto por domicilio */
  const P = [], sinUb = [];
  L.forEach(e => { const la = +e.lat, lo = +e.lng; if (e.lat === '' || e.lat == null || !isFinite(la) || !isFinite(lo)) { sinUb.push(e); return; }
    const k = e.familia ? 'F:' + e.familia : 'E:' + e.colegio + '|' + e.clave; let p = P.find(x => x.k === k); if (!p) { p = { k, lat: la, lng: lo, est: [], dir: dirTxtE(e) }; P.push(p); } p.est.push(e); });
  separaPins(P);
  const citaDe = (p) => p.est.map(e => e.cita || '').sort().find(Boolean) || '';
  const ST = { dia: hoyISO(), modo: 'todos', ini: null, hora: '09:00', dur: 90 };
  const ov = h('div', { class: 'mapov', role: 'dialog', 'aria-label': 'Mapa de mis visitas' }), cuerpo = h('div', { class: 'mapcu' }), mapa = h('div', { class: 'mapdiv' }), aviso = h('p', { class: 'nota', role: 'status' }, '');
  const cerrar = () => { ov.remove(); document.body.style.overflow = ''; render(); };
  ov.append(h('div', { class: 'maphd' }, h('b', {}, 'Mis visitas en el mapa'), h('button', { class: 'mapx', onclick: cerrar, 'aria-label': 'Cerrar' }, 'Cerrar ✕')), cuerpo);
  document.body.append(ov); document.body.style.overflow = 'hidden';
  cuerpo.append(mapa, aviso);
  let Lf, capa, mp;
  try { Lf = await cargaLeaflet(); } catch (e) { mapa.remove(); aviso.className = 'nota mal'; aviso.textContent = e.message; }
  if (Lf) {
    mp = Lf.map(mapa, { zoomControl: true, attributionControl: true });
    const tl = Lf.tileLayer('https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png', { maxZoom: 19, attribution: '© OpenStreetMap' }).addTo(mp);
    let avisado = false; tl.on('tileerror', () => { if (avisado) return; avisado = true; aviso.textContent = 'Sin calles: en el simulador el mapa solo muestra los nombres de los municipios como referencia. En la app publicada se ve el mapa completo de calles.'; ciudadesRef(Lf, mp); });
    capa = Lf.layerGroup().addTo(mp);
    if (P.length) mp.fitBounds(Lf.latLngBounds(P.map(p => [p.lat, p.lng])).pad(0.25)); else mp.setView([20.67, -103.35], 11);
  }
  const lista = h('div', {}), ctrl = h('div', { class: 'mapctl' });
  cuerpo.append(ctrl, lista);
  const pinta = () => {
    const sel = ST.modo === 'dia' ? P.filter(p => citaDe(p).slice(0, 10) === ST.dia) : P.slice();
    const R = ST.modo === 'dia' && sel.every(p => citaDe(p)) && ST.orden === 'hora' ? sel.slice().sort((a, b) => citaDe(a).localeCompare(citaDe(b))) : ordenRuta(sel, ST.ini);
    /* mapa */
    if (capa) { capa.clearLayers();
      P.forEach(p => { if (R.includes(p)) return; Lf.circleMarker([p.lat, p.lng], { radius: 7, color: '#fff', weight: 2, fillColor: '#9aa5b1', fillOpacity: 1 }).addTo(capa).bindPopup((() => { const t = document.createElement('div'); t.textContent = p.est.map(e => e.clave + ' · ' + nom(e)).join(' / '); return t; })()); });
      if (ST.ini) Lf.circleMarker([ST.ini.lat, ST.ini.lng], { radius: 8, color: '#fff', weight: 2, fillColor: '#1a7f37', fillOpacity: 1 }).addTo(capa).bindTooltip('Tu ubicación');
      const ruta = (ST.ini ? [ST.ini] : []).concat(R).map(p => [p.lat, p.lng]); if (ruta.length > 1) Lf.polyline(ruta, { color: '#0b6fb8', weight: 3, opacity: .8, dashArray: '6 6' }).addTo(capa);
      R.forEach((p, i) => { const m = Lf.marker([p.lat, p.lng], { icon: Lf.divIcon({ className: 'mappin', html: '<span>' + (i + 1) + '</span>', iconSize: [28, 28], iconAnchor: [14, 28] }) }).addTo(capa);
        const t = document.createElement('div'); t.textContent = (i + 1) + '. ' + p.est.map(e => e.clave + ' · ' + nom(e)).join(' / '); m.bindPopup(t); }); }
    /* controles */
    const fechaI = h('input', { type: 'date', value: ST.dia, 'aria-label': 'Día de la ruta' }); fechaI.addEventListener('change', () => { ST.dia = fechaI.value || hoyISO(); pinta(); });
    const modo = (v, t) => h('button', { class: ST.modo === v ? 'pri' : 'sec', onclick: () => { ST.modo = v; pinta(); } }, t);
    const horaI = h('input', { type: 'time', value: ST.hora, 'aria-label': 'Hora de la primera visita' }); horaI.addEventListener('change', () => { ST.hora = horaI.value || '09:00'; });
    const durI = h('select', { 'aria-label': 'Tiempo por visita' }, ...[60, 90, 120, 150, 180].map(m => { const o = h('option', { value: m }, (m / 60 % 1 ? (m / 60).toFixed(1) : m / 60) + ' h por visita'); if (m === ST.dur) o.selected = true; return o; })); durI.addEventListener('change', () => { ST.dur = +durI.value; });
    const km = R.reduce((s, p, i) => s + (i ? kmEntre(R[i - 1], p) : ST.ini ? kmEntre(ST.ini, p) : 0), 0);
    const tramos = []; for (let i = 0; i < R.length; i += 9) tramos.push(R.slice(i, i + 9 + (i + 9 < R.length ? 1 : 0)));
    ctrl.replaceChildren(...[
      h('div', { class: 'maprow' }, modo('todos', 'Todos mis pendientes (' + P.length + ')'), modo('dia', 'Agendados el día')),
      ST.modo === 'dia' ? h('div', { class: 'maprow' }, fechaI, h('button', { class: ST.orden === 'hora' ? 'pri' : 'sec', onclick: () => { ST.orden = ST.orden === 'hora' ? '' : 'hora'; pinta(); } }, ST.orden === 'hora' ? 'Orden: por hora de cita' : 'Orden: por cercanía')) : null,
      h('div', { class: 'maprow' }, h('button', { class: 'sec', onclick: () => {
        if (!navigator.geolocation) { aviso.textContent = 'Este dispositivo no da tu ubicación: la ruta empieza en el primer domicilio.'; return; }
        aviso.textContent = 'Buscando tu ubicación…';
        navigator.geolocation.getCurrentPosition((g) => { ST.ini = { lat: g.coords.latitude, lng: g.coords.longitude }; aviso.textContent = 'La ruta empieza en tu ubicación actual.'; pinta(); },
          () => { aviso.textContent = 'No se pudo obtener tu ubicación (revisa el permiso de ubicación). La ruta empieza en el primer domicilio.'; }, { enableHighAccuracy: true, timeout: 12000 });
      } }, ST.ini ? '📍 Partir de mi ubicación ✓' : '📍 Partir de mi ubicación'), ST.ini ? h('button', { class: 'lnk2', onclick: () => { ST.ini = null; pinta(); } }, 'Quitar') : null),
      R.length ? h('p', { class: 'nota' }, R.length + (R.length === 1 ? ' domicilio' : ' domicilios') + ' · ' + km.toFixed(1) + ' km en línea recta' + (ST.modo === 'todos' ? ' · orden sugerido por cercanía' : '')) : h('p', { class: 'nota' }, ST.modo === 'dia' ? 'No tienes visitas agendadas ese día.' : 'Ninguno de tus estudios tiene ubicación en el mapa todavía.'),
      R.length ? h('div', { class: 'maprow' }, ...tramos.map((t, i) => h('a', { class: 'btnlink', href: gmDir(t, i === 0 ? ST.ini : null), target: '_blank', rel: 'noopener' }, tramos.length > 1 ? 'Abrir tramo ' + (i + 1) + ' en Google Maps' : 'Abrir la ruta en Google Maps'))) : null,
      R.length ? h('details', { class: 'mapag' }, h('summary', {}, 'Agendar toda esta ruta en un día'),
        h('div', { class: 'maprow' }, (() => { const f = h('input', { type: 'date', value: ST.dia < hoyISO() ? hoyISO() : ST.dia, min: hoyISO(), 'aria-label': 'Día' }); f.addEventListener('change', () => { ST.dia = f.value && f.value >= hoyISO() ? f.value : hoyISO(); f.value = ST.dia; }); return f; })(), horaI, durI),
        h('button', { class: 'pri', onclick: async (ev) => {
          const b = ev.currentTarget; b.disabled = true; aviso.textContent = 'Agendando…';
          try { let [hh, mm] = ST.hora.split(':').map(Number); hh = hh || 9; mm = mm || 0;
            if (ST.dia < hoyISO() || ST.dia + 'T' + String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0') < ahoraISO()) throw new Error('No se puede agendar en una fecha u hora que ya pasó. Elige una fecha a partir de hoy.');
            { let h2 = hh, m2 = mm; const enR = new Set(R.flatMap(p => p.est.map(e => e.clave)));
              for (const p of R) { const c = ST.dia + 'T' + String(h2).padStart(2, '0') + ':' + String(m2).padStart(2, '0'), ch = choqueCita(c, [...enR], L, nom); if (ch) throw new Error(ch); m2 += ST.dur; h2 += Math.floor(m2 / 60); m2 %= 60; }
              if (ST.dur < MIN_ENTRE_VISITAS) throw new Error('Deja al menos 1 hora entre familias distintas.'); }
            for (const p of R) { const c = ST.dia + 'T' + String(hh).padStart(2, '0') + ':' + String(mm).padStart(2, '0'); await agendarAPI(p.est.map(e => e.clave), c); p.est.forEach(e => e.cita = c); mm += ST.dur; hh += Math.floor(mm / 60); mm %= 60; }
            aviso.textContent = 'Listo: ' + R.length + ' visitas agendadas el ' + citaFmt(ST.dia + 'T00:00').split(',')[0] + '.'; ST.modo = 'dia'; ST.orden = 'hora'; pinta();
          } catch (e) { aviso.textContent = e.message; } finally { b.disabled = false; } } }, 'Agendar en este orden')) : null].filter(Boolean));
    /* lista de paradas */
    lista.replaceChildren(...[...R.map((p, i) => paradaTS(p, i, R, nom, pinta, aviso, L, cerrar)),
      sinUb.length ? h('div', { class: 'card', style: 'margin-top:10px' }, h('b', {}, 'Sin ubicación en el mapa (' + sinUb.length + ')'), h('p', { class: 'nota' }, 'La oficina puede acomodar estos domicilios en su mapa. Mientras, ábrelos en Google Maps:'),
        ...sinUb.map(e => h('div', { class: 'maprow' }, h('span', {}, e.clave + ' · ' + nom(e) + ' — ' + [domE(e), e.fracc, e.colonia, e.municipio].filter(Boolean).join(', ')), h('a', { class: 'btnlink', href: 'https://www.google.com/maps/search/?api=1&query=' + encodeURIComponent([[e.domicilio, e.num_ext].filter(Boolean).join(' '), e.fracc, e.colonia, e.cp, e.municipio, 'México'].filter(Boolean).join(', ')), target: '_blank', rel: 'noopener' }, 'Buscar')))) : null].filter(Boolean));
    if (mp) setTimeout(() => mp.invalidateSize(), 50);
  };
  pinta();
}
/* Una TS no puede tener dos familias distintas a la misma hora: entre visitas debe haber al menos 1 hora */
const MIN_ENTRE_VISITAS = 60;
function choqueCita(v, claves, L, nom) {
  if (!v) return '';
  const t = new Date(v).getTime(), set = new Set(claves);
  const o = (L || []).find(e => e.cita && !set.has(e.clave) && Math.abs(new Date(e.cita).getTime() - t) < MIN_ENTRE_VISITAS * 60000);
  return o ? 'Ya tienes la visita de ' + o.clave + ' · ' + nom(o) + ' el ' + citaFmt(o.cita) + '. Deja al menos 1 hora entre familias distintas.' : '';
}
function paradaTS(p, i, R, nom, pinta, aviso, L, cerrar) {
  const ant = i ? R[i - 1] : null, e0 = p.est[0], c = p.est.map(e => e.cita || '').sort().find(Boolean) || '';
  const fi = h('input', { type: 'datetime-local', value: c, min: hoyISO() + 'T00:00', 'aria-label': 'Fecha y hora de la cita' });
  const caja = h('div', { class: 'maprow', style: 'display:none' }, fi,
    h('button', { class: 'pri', onclick: async (ev) => { const b = ev.currentTarget; b.disabled = true; try { const v = (fi.value || '').slice(0, 16), ch = v && v < ahoraISO() ? 'No se puede agendar en una fecha u hora que ya pasó. Elige una fecha a partir de hoy.' : choqueCita(v, p.est.map(e => e.clave), L, nom); if (ch) { aviso.className = 'nota mal'; aviso.textContent = ch; b.disabled = false; return; } aviso.className = 'nota'; await agendarAPI(p.est.map(e => e.clave), v); p.est.forEach(e => e.cita = v); aviso.textContent = v ? 'Cita guardada: ' + citaFmt(v) : 'Cita quitada.'; pinta(); } catch (x) { aviso.textContent = x.message; b.disabled = false; } } }, 'Guardar cita'),
    c ? h('button', { class: 'lnk2', onclick: async () => { try { await agendarAPI(p.est.map(e => e.clave), ''); p.est.forEach(e => e.cita = ''); aviso.textContent = 'Cita quitada.'; pinta(); } catch (x) { aviso.textContent = x.message; } } }, 'Quitar cita') : null);
  return h('div', { class: 'mapst' },
    h('div', { class: 'mapn' }, String(i + 1)),
    h('div', { class: 'mapinfo' },
      ...p.est.map(e => h('b', {}, e.clave + ' · ' + nom(e))),
      h('small', {}, [...new Set(p.est.map(e => e.colegio))].join(' · ')),
      h('small', {}, [domE(e0), e0.fracc, e0.colonia, e0.municipio].filter(Boolean).join(', ') + (ant ? ' · ' + kmEntre(ant, p).toFixed(1) + ' km de la anterior' : '')),
      !e0.municipio && !e0.cp && e0.ubicacion !== 'Manual' ? h('small', { style: 'color:#d08a1a;font-weight:600' }, '⚠ Domicilio incompleto (sin colonia, C.P. ni municipio): Google Maps puede no encontrarlo. Pide a la oficina que lo complete.') : null,
      c ? h('small', { style: 'color:var(--az);font-weight:700' }, '📅 ' + citaFmt(c)) : h('small', {}, 'Sin cita'),
      h('div', { class: 'maprow' },
        h('button', { class: 'sec', onclick: () => { caja.style.display = caja.style.display === 'none' ? '' : 'none'; } }, c ? 'Cambiar cita' : '📅 Agendar'),
        h('a', { class: 'btnlink', href: gmDir([p]), target: '_blank', rel: 'noopener' }, 'Cómo llegar'),
        h('button', { class: 'sec', onclick: () => { cerrar(); cargarAsignado(e0, L); } }, 'Abrir estudio')),
      caja));
}

/* Si no cargan las calles (simulador o sin internet), se ponen los nombres de los municipios como referencia */
function ciudadesRef(Lf, mp) { [['Guadalajara',20.6767,-103.3475],['Zapopan',20.7214,-103.3918],['Tlaquepaque',20.6409,-103.3127],['Tonalá',20.6243,-103.2341],['Tlajomulco',20.4737,-103.4447],['El Salto',20.5194,-103.1814],['Querétaro',20.5888,-100.3899],['Corregidora',20.5420,-100.4430],['El Marqués',20.6170,-100.3220],['Juriquilla',20.7000,-100.4500]].forEach(([n, a, b]) => Lf.marker([a, b], { interactive: false, icon: Lf.divIcon({ className: 'mapciu', html: '<span>' + n + '</span>', iconSize: [110, 18], iconAnchor: [55, 9] }) }).addTo(mp)); }

/* ---------- Fotos de la vivienda (3 a 4, van en la última hoja del reporte) ---------- */
const u8b64 = (u) => { let t = ''; for (let i = 0; i < u.length; i += 8192) t += String.fromCharCode.apply(null, u.subarray(i, i + 8192)); return btoa(t); };
const b64u8 = (b) => Uint8Array.from(atob(b || ''), c => c.charCodeAt(0));
const claveFotos = () => (typeof famClave === 'function' ? famClave() : S.d.clave_estudio) || S.d.clave_estudio || '';
/* JPEG más ligero para el PDF (máx. 1000 px) */
async function jpgPDF(blob) {
  const u = URL.createObjectURL(blob);
  try { const im = new Image(); await new Promise((ok, no) => { im.onload = ok; im.onerror = no; im.src = u; });
    const k = Math.min(1, 1000 / Math.max(im.naturalWidth, im.naturalHeight)), c = document.createElement('canvas'); c.width = Math.round(im.naturalWidth * k); c.height = Math.round(im.naturalHeight * k);
    const g = c.getContext('2d'); g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); g.drawImage(im, 0, 0, c.width, c.height);
    const b = await new Promise(r => c.toBlob(r, 'image/jpeg', 0.75)); return { w: c.width, h: c.height, bytes: new Uint8Array(await b.arrayBuffer()) };
  } finally { URL.revokeObjectURL(u); }
}
async function fotosCasaPDF(clave) {
  if (typeof OFIC !== 'undefined' && OFIC) return (OFIC.fotosCasa || []).map(f => ({ tipo: f.tipo, w: f.w, h: f.h, bytes: b64u8(f.b64) }));
  const cl = clave || claveFotos(); if (!cl) return [];
  try { const L = (await FDB.deClave(cl)).filter(f => f.casa).sort((a, b) => a.fecha - b.fecha).slice(0, 4), out = [];
    for (const f of L) out.push({ tipo: f.tipo, ...(await jpgPDF(f.blob)) }); return out; } catch (e) { return []; }
}
function fotosCasaCard() {
  const card = h('div', { class: 'card' }, h('h3', {}, 'Fotos de la vivienda'), h('p', { class: 'nota' }, 'Al terminar la entrevista, toma de 3 a 4 fotos ilustrativas de la casa, o adjunta las que la familia haya enviado por correo o WhatsApp. Van en la última hoja del reporte.'));
  if (OFI) { card.append(h('p', { class: 'nota' }, (OFIC && OFIC.fotosCasa && OFIC.fotosCasa.length ? OFIC.fotosCasa.length + ' fotos tomadas por la trabajadora social. ' : 'Este estudio no tiene fotos de la vivienda. ') + 'Desde la oficina no se cambian.')); return card; }
  const clave = claveFotos();
  if (!clave) { card.append(h('p', { class: 'nota' }, 'Captura primero la clave del estudio (sección Estudiante) para poder tomar fotos.')); return card; }
  const cam = h('input', { type: 'file', accept: 'image/*', capture: 'environment', style: 'display:none' }), gal = h('input', { type: 'file', accept: 'image/*', multiple: 'multiple', style: 'display:none' });
  const est = h('p', { class: 'nota', role: 'status' }, ''), grid = h('div', { class: 'fotos casa' }), bts = h('div', { class: 'row', style: 'gap:8px;flex-wrap:wrap' });
  const pintar = async () => {
    let L = []; try { L = (await FDB.deClave(clave)).filter(f => f.casa).sort((a, b) => a.fecha - b.fecha); } catch (e) {}
    S.d._fotosCasa = L.length; save();
    grid.replaceChildren(...L.map((f, i) => { const u = URL.createObjectURL(f.blob);
      return h('div', { class: 'foto' }, h('img', { src: u, alt: 'Foto ' + (i + 1) + ' de la vivienda' }), h('button', { 'aria-label': 'Quitar foto', onclick: async () => { await FDB.quitar(f.id); pintar(); } }, '×')); }));
    const lleno = L.length >= 4;
    bts.replaceChildren(...(lleno ? [] : [esPC() ? null : h('button', { class: 'sec add', style: 'width:auto', onclick: () => cam.click() }, '📷 Tomar foto'), h('button', { class: esPC() ? 'sec add' : 'lnk2', style: esPC() ? 'width:auto' : '', onclick: () => gal.click() }, '📎 Adjuntar fotos recibidas (correo o WhatsApp)')].filter(Boolean)));
    est.className = 'nota' + (L.length < 3 ? ' mal' : '');
    est.textContent = L.length >= 3 ? L.length + ' de 4 fotos ✓' + (lleno ? ' (máximo alcanzado)' : '') : 'Llevas ' + L.length + ' de mínimo 3 fotos.';
  };
  const agrega = async (inp) => { const fs = [...inp.files]; inp.value = ''; if (!fs.length) return; est.textContent = 'Guardando foto…';
    let n = (await FDB.deClave(clave)).filter(f => f.casa).length;
    for (const f of fs) { if (n >= 4) break; try { await FDB.agregar({ clave, casa: true, tipo: 'Vivienda', fecha: Date.now(), blob: await comprimir(f) }); n++; } catch (e) { est.textContent = 'No se pudo guardar una foto.'; } }
    pintar(); };
  const agregaL = async (fs) => { const dt = { files: fs, value: '' }; await agrega(dt); };
  cam.addEventListener('change', () => agrega(cam)); gal.addEventListener('change', () => agrega(gal)); soltarAqui(card, agregaL);
  card.append(bts, cam, gal, grid, est);
  pintar();
  return card;
}
