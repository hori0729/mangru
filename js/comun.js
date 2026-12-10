import { createClient } from 'https://esm.sh/@supabase/supabase-js@2';
import { SUPABASE_URL, SUPABASE_ANON_KEY } from '../config.js';

export const sb = createClient(SUPABASE_URL, SUPABASE_ANON_KEY, {
  auth: { persistSession: true, autoRefreshToken: true },
  realtime: { params: { eventsPerSecond: 20 } },
});

export const $ = (s, r = document) => r.querySelector(s);
export const esc = (t) => String(t ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
export const pct = (x) => `${Math.round((x ?? 0) * 100)} %`;

// ───── Sesión anónima ─────
export async function sesion() {
  const { data: { session } } = await sb.auth.getSession();
  if (session) return session;
  const { data, error } = await sb.auth.signInAnonymously();
  if (error) throw error;
  return data.session;
}

// ───── Reloj del servidor (para cuentas regresivas exactas en todos los celulares) ─────
let desfase = 0;
export async function sincronizarReloj() {
  const t0 = Date.now();
  const { data, error } = await sb.rpc('ahora');
  if (error || !data) return;
  const t1 = Date.now();
  desfase = new Date(data).getTime() - (t0 + t1) / 2;
}
export const ahora = () => Date.now() + desfase;
export const segundosRestantes = (termina) => termina ? Math.max(0, Math.ceil((new Date(termina).getTime() - ahora()) / 1000)) : 0;

// ───── Embeddings en el navegador: Supabase/gte-small (384 dim) ─────
let extractor;
export function cargarModelo(alProgresar) {
  extractor ??= (async () => {
    const { pipeline } = await import('https://cdn.jsdelivr.net/npm/@huggingface/transformers@3');
    return pipeline('feature-extraction', 'Supabase/gte-small', {
      dtype: 'q8',
      progress_callback: (p) => alProgresar?.(p),
    });
  })();
  extractor.catch(() => { extractor = undefined; });
  return extractor;
}
export async function embedding(texto) {
  const ex = await cargarModelo();
  const salida = await ex(texto, { pooling: 'mean', normalize: true });
  return Array.from(salida.data);
}

// ───── Estado del juego ─────
export async function leerJuego() {
  const { data, error } = await sb.from('juego').select('*').eq('id', 1).single();
  if (error) throw error;
  return data;
}
export async function leerMensaje(id) {
  if (!id) return null;
  const { data } = await sb.from('mensajes')
    .select('id,texto,remitente,canal,es_estafa,origen,ronda,autor,similitud,patron,cazado,revelado')
    .eq('id', id).single();
  return data;
}
export async function contarVotos(mensajeId) {
  const { data } = await sb.from('votos').select('dice_estafa').eq('mensaje_id', mensajeId);
  const estafa = (data ?? []).filter((v) => v.dice_estafa).length;
  return { estafa, real: (data ?? []).length - estafa, total: (data ?? []).length };
}

/**
 * Suscripción Realtime + respaldo por sondeo: si el canal se cae, la sala sigue jugando.
 * cb(evento) recibe { tabla, tipo, nuevo }.
 */
export function escuchar(nombre, tablas, cb, { sondeo = 4000 } = {}) {
  const aviso = avisoSinConexion();
  let canal = sb.channel(nombre);
  for (const t of tablas) {
    canal = canal.on('postgres_changes', { event: '*', schema: 'public', table: t }, (p) =>
      cb({ tabla: t, tipo: p.eventType, nuevo: p.new, viejo: p.old }));
  }
  canal.subscribe((estado) => {
    if (estado === 'SUBSCRIBED') { aviso.hidden = true; cb({ tabla: '*', tipo: 'conectado' }); }
    if (['CHANNEL_ERROR', 'TIMED_OUT', 'CLOSED'].includes(estado)) aviso.hidden = false;
  });
  addEventListener('offline', () => { aviso.hidden = false; });
  addEventListener('online', () => { aviso.hidden = true; cb({ tabla: '*', tipo: 'conectado' }); });
  const id = setInterval(() => cb({ tabla: '*', tipo: 'sondeo' }), sondeo);
  return () => { clearInterval(id); sb.removeChannel(canal); };
}

function avisoSinConexion() {
  let el = document.getElementById('sin-conexion');
  if (el) return el;
  el = document.createElement('div');
  el.id = 'sin-conexion'; el.className = 'sin-conexion'; el.hidden = true; el.setAttribute('role', 'status');
  el.innerHTML = `<img src="assets/sin-conexion.webp" alt=""><div><strong>Sin conexión en vivo</strong><span class="silencio">Reintentando…</span></div>`;
  document.body.append(el);
  return el;
}

// ───── Íconos SVG ─────
const i = (d) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
export const icono = {
  alerta: i('<path d="M12 3 2 20h20L12 3z"/><path d="M12 10v4M12 17.5v.01"/>'),
  check: i('<path d="m5 12.5 4.5 4.5L19 7.5"/>'),
  escudo: i('<path d="M12 3 4 6v6c0 4.5 3.4 8.3 8 9 4.6-.7 8-4.5 8-9V6l-8-3z"/><path d="m9 12 2 2 4-4"/>'),
  vector: i('<circle cx="5" cy="19" r="2"/><circle cx="19" cy="5" r="2"/><circle cx="17" cy="17" r="2"/><path d="M6.5 17.5 17.5 6.5M7 19h8"/>'),
  sms: i('<path d="M4 5h16v11H8l-4 4V5z"/>'),
  whatsapp: i('<path d="M20 12a8 8 0 0 1-11.8 7L4 20l1.1-4A8 8 0 1 1 20 12z"/>'),
  correo: i('<rect x="3" y="5" width="18" height="14" rx="2"/><path d="m3 7 9 6 9-6"/>'),
  reloj: i('<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/>'),
  copa: i('<path d="M8 4h8v5a4 4 0 0 1-8 0V4z"/><path d="M8 6H5a3 3 0 0 0 3 4M16 6h3a3 3 0 0 1-3 4M12 13v4M8 21h8M9 17h6"/>'),
  mascara: i('<path d="M4 6c3 1.5 13 1.5 16 0 0 7-3 12-8 12S4 13 4 6z"/><path d="M8.5 10.5h2M13.5 10.5h2M10 14.5c1.2.8 2.8.8 4 0"/>'),
  enviar: i('<path d="m4 12 16-8-6 16-2.5-6.5L4 12z"/>'),
};

export function burbuja(m, { haz = false } = {}) {
  if (!m) return '';
  const canal = m.canal || 'sms';
  return `<article class="burbuja ${canal} ${haz ? 'haz' : ''}">
    <div class="de">${icono[canal] ?? icono.sms}<span>${esc(m.remitente)}</span></div>
    <p class="texto">${esc(m.texto)}</p>
  </article>`;
}
