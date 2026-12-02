/* INSEDE · Funciones de la app instalable:
   - Descargas de Excel/PDF fuera de Claude
   - Fotos de documentos (se guardan en el dispositivo)
   - Envío del estudio a Google Drive (carpeta por colegio) */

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

/* ---------- Tarjeta: Fotos de documentos (en Resumen) ---------- */
function fotosCard() {
  const clave = S.d.clave_estudio || '';
  const card = h('div', { class: 'card extra' }, h('h3', {}, 'Fotos de documentos'));
  if (!clave) { card.append(h('p', { class: 'nota' }, 'Captura primero la clave del estudio (sección Estudiante) para poder agregar fotos.')); return card; }
  const sel = h('select', { id: 'f_tipo', 'aria-label': 'Tipo de documento' }, TIPOS_DOC.map((t) => h('option', { value: t }, t)));
  const inp = h('input', { type: 'file', accept: 'image/*', multiple: 'multiple', style: 'display:none' });
  const est = h('p', { class: 'nota', role: 'status' }, '');
  const grid = h('div', { class: 'fotos' });
  const pintar = async () => {
    const L = await FDB.deClave(clave);
    grid.replaceChildren(...L.map((f) => {
      const u = URL.createObjectURL(f.blob);
      return h('div', { class: 'foto' }, h('img', { src: u, alt: f.tipo }), h('span', {}, f.tipo),
        h('button', { 'aria-label': 'Quitar foto', onclick: async () => { await FDB.quitar(f.id); pintar(); } }, '×'));
    }));
    est.textContent = L.length ? L.length + (L.length === 1 ? ' foto guardada' : ' fotos guardadas') + ' en este dispositivo.' : 'Aún no hay fotos para este estudio.';
  };
  inp.addEventListener('change', async () => {
    const fs = [...inp.files]; inp.value = ''; if (!fs.length) return;
    est.textContent = 'Guardando fotos…';
    for (const f of fs) { try { await FDB.agregar({ clave, tipo: sel.value, fecha: Date.now(), blob: await comprimir(f) }); } catch (e) { est.textContent = 'No se pudo guardar una foto.'; } }
    pintar();
  });
  card.append(h('div', { class: 'campo' }, h('label', { for: 'f_tipo' }, 'Tipo de documento'), sel),
    h('button', { class: 'sec add', onclick: () => inp.click() }, '📷 Tomar o elegir foto'), inp, grid, est);
  pintar();
  return card;
}

/* ---------- Envío a Google Drive ---------- */
const LSD = 'insede-drive-envios', LST = 'insede-drive-codigo';
const envios = () => { try { return JSON.parse(localStorage.getItem(LSD)) || {}; } catch (e) { return {}; } };
const b64 = (blob) => new Promise((ok, no) => { const r = new FileReader(); r.onload = () => ok(String(r.result).split(',')[1]); r.onerror = no; r.readAsDataURL(blob); });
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
  const base = { token, colegio: rec.d.colegio || 'Sin colegio', clave: rec.clave, nombre: nom };
  const archivos = [
    { archivo: 'Estudio_' + rec.clave + '.pdf', mime: 'application/pdf', blob: await pdf(m) },
    { archivo: 'Estudio_' + rec.clave + '.xlsx', mime: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet', blob: xlsx(m) },
  ];
  const fotos = await FDB.deClave(rec.clave), cuenta = {};
  fotos.forEach((f) => { cuenta[f.tipo] = (cuenta[f.tipo] || 0) + 1; archivos.push({ archivo: f.tipo + ' ' + cuenta[f.tipo] + '.jpg', mime: 'image/jpeg', blob: f.blob, sub: 'Documentos' }); });
  let url = '';
  for (let i = 0; i < archivos.length; i++) {
    const a = archivos[i]; avisar('Enviando ' + (i + 1) + ' de ' + archivos.length + '…');
    const j = await postDrive({ ...base, archivo: a.archivo, mime: a.mime, sub: a.sub || '', b64: await b64(a.blob) });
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
function asignadosCard() {
  const box = h('div', { class: 'campo extra' });
  if (!urlDrive()) return box;
  const est = h('p', { class: 'nota', role: 'status' }, '');
  const btn = h('button', { class: 'sec add', style: 'margin:4px 0 0', onclick: async () => {
    const ts = (S.d.clave_ts || '').trim(), token = localStorage.getItem(LST) || '';
    if (!ts) { est.className = 'nota mal'; est.textContent = 'Escribe primero tu clave de trabajadora social.'; return; }
    if (!token) { est.className = 'nota mal'; est.textContent = 'Falta el código de acceso (Resumen → Google Drive).'; return; }
    if (!navigator.onLine) { est.className = 'nota mal'; est.textContent = 'Necesitas internet para consultar tus estudios.'; return; }
    est.className = 'nota'; est.textContent = 'Consultando…';
    try {
      const r = await fetch(urlDrive(), { method: 'POST', body: JSON.stringify({ accion: 'mis_estudios', token, ts }) }), j = await r.json();
      if (!j.ok) throw new Error(j.error === 'codigo' ? 'El código de acceso no es correcto.' : j.error);
      if (!j.estudios.length) { est.textContent = 'No tienes estudios pendientes asignados.'; return; }
      const sel = h('select', { 'aria-label': 'Estudio asignado' }, h('option', { value: '' }, 'Elige un estudio (' + j.estudios.length + ')…'),
        j.estudios.map((e, i) => h('option', { value: i }, e.clave + ' · ' + [e.alumno, e.apellidos].join(' ').trim() + ' · ' + e.colegio)));
      sel.addEventListener('change', () => {
        const e = j.estudios[sel.value]; if (!e) return;
        if (S.d.nombre && !confirm('Se llenarán los datos del estudio ' + e.clave + '. ¿Continuar?')) { sel.value = ''; return; }
        Object.assign(S.d, { clave_asignada: true, clave_estudio: e.clave, colegio: e.colegio, colegio_sel: e.colegio, nivel: e.nivel || S.d.nivel,
          nombre: nomP([e.alumno, e.apellidos].join(' ').replace(/\s+/g, ' ').trim()), domicilio: e.domicilio || S.d.domicilio, telefono: String(e.telefono || '').replace(/\D/g, '').slice(-10) || S.d.telefono });
        if (/^Nueva$/i.test(e.beca)) S.d.beca = 'Nueva';
        save(); render();
      });
      est.replaceChildren(sel);
    } catch (err) { est.className = 'nota mal'; est.textContent = err.message || 'No se pudo consultar.'; }
  } }, 'Cargar estudio asignado');
  box.append(btn, est);
  return box;
}
