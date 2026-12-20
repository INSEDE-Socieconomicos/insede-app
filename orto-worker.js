/* INSEDE · Diccionario de español (México) en segundo plano para el corrector de los cuadros de texto */
self.window = self;
importScripts('dic/nspell.js?v=1');
let sp = null;
Promise.all([fetch('dic/es-MX.aff?v=1').then((r) => r.text()), fetch('dic/es-MX.dic?v=1').then((r) => r.text())])
  .then(([aff, dic]) => { sp = self.NSpell(aff, dic); postMessage({ listo: true }); })
  .catch(() => {});
onmessage = (e) => {
  const m = e.data || {};
  if (m.extra && sp) { m.extra.forEach((w) => sp.add(w)); return; }
  const r = {};
  if (sp) (m.palabras || []).forEach((w) => { let ok = sp.correct(w); r[w] = { ok, sug: ok ? [] : sp.suggest(w).slice(0, 4) }; });
  postMessage({ id: m.id, r });
};
