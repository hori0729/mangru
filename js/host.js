import { sb, $, esc, pct, sesion, sincronizarReloj, segundosRestantes, cargarModelo, embedding,
  leerJuego, escuchar, icono } from './comun.js';

const clave = new URLSearchParams(location.search).get('clave');
const SEG_VOTO = 10;
const MAX_ESTAFAS_R2 = 7;
const LLAVE_COLA = 'mangru-cola-ronda-2';

let juego = null;
let cola = [];
let reveladoAuto = null;

$('#pastilla').innerHTML = `${icono.vector}<span>Search embeddings · pgvector</span>`;

const log = (t, error = false) => { const el = $('#log'); el.textContent = t; el.classList.toggle('error', error); };
const host = async (fase, ronda = null, mensaje_id = null, segundos = null) => {
  const { error } = await sb.rpc('host', { clave, fase, ronda, mensaje_id, segundos });
  if (error) { log(error.message, true); throw error; }
  await refrescar();
};
const barajar = (a) => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };

async function iniciar() {
  if (!clave) { $('#sin-clave').hidden = false; return; }
  await sesion();
  sincronizarReloj();
  const { data: ok } = await sb.rpc('es_anfitrion', { p_clave: clave });
  if (!ok) { $('#registrar').hidden = false; return; }
  abrirPanel();
}

$('#b-registrar').addEventListener('click', async () => {
  const { data, error } = await sb.rpc('inicializar_clave', { p_clave: clave });
  if (error) { alert(error.message); return; }
  if (!data) { alert('Ya hay otra clave registrada. Usa esa.'); return; }
  $('#registrar').hidden = true;
  abrirPanel();
});

function abrirPanel() {
  $('#panel').hidden = false;
  escuchar('host', ['juego', 'votos', 'jugadores', 'mensajes'], () => programar(), { sondeo: 2000 });
  refrescar();
  setInterval(tic, 300);
}

let espera = null;
const programar = () => { clearTimeout(espera); espera = setTimeout(refrescar, 200); };

async function refrescar() {
  juego = await leerJuego();
  $('#s-fase').textContent = juego.fase;
  $('#s-ronda').textContent = juego.ronda;
  $('#umbral').value = juego.umbral;
  $('#umbral-v').textContent = Number(juego.umbral).toFixed(2).replace('.', ',');
  const [{ count: nj }, votos] = await Promise.all([
    sb.from('jugadores').select('id', { count: 'exact', head: true }),
    juego.mensaje_id ? sb.from('votos').select('jugador', { count: 'exact', head: true }).eq('mensaje_id', juego.mensaje_id) : { count: 0 },
  ]);
  $('#s-jugadores').textContent = nj ?? 0;
  $('#s-votos').textContent = votos.count ?? 0;
  await cargarCola();
}

function tic() {
  if (!juego) return;
  const s = juego.fase === 'votar' || juego.fase === 'escribir' ? segundosRestantes(juego.termina) : null;
  $('#s-reloj').textContent = s ?? '—';
  if ($('#auto').checked && juego.fase === 'votar' && juego.termina && s === 0 && reveladoAuto !== juego.mensaje_id) {
    reveladoAuto = juego.mensaje_id;
    setTimeout(() => host('revelar', juego.ronda, juego.mensaje_id).catch(() => {}), 1200);
  }
}

// ───── Cola de mensajes ─────
async function cargarCola() {
  let ids;
  if (juego.ronda === 2) {
    try { ids = JSON.parse(localStorage.getItem(LLAVE_COLA) || '[]'); } catch { ids = []; }
  }
  let q = sb.from('mensajes').select('id,texto,remitente,es_estafa,origen,revelado');
  q = juego.ronda === 2 ? q.in('id', ids.length ? ids : [0]) : q.eq('ronda', 1).eq('origen', 'sistema').order('id');
  const { data } = await q;
  cola = juego.ronda === 2 ? ids.map((id) => data?.find((m) => m.id === id)).filter(Boolean) : (data ?? []);
  $('#cola-t').textContent = `Cola de la ronda ${juego.ronda} (${cola.filter((m) => m.revelado).length}/${cola.length})`;
  $('#cola').innerHTML = cola.map((m, i) => `
    <li class="${m.id === juego.mensaje_id ? 'actual' : ''} ${m.revelado ? 'hecho' : ''}">
      <span>${i + 1}</span><span class="t">${esc(m.texto)}</span>
      <span class="${m.es_estafa ? 'estafa-c' : 'real-c'}">${m.origen === 'jugador' ? 'jugador' : m.es_estafa ? 'estafa' : 'real'}</span>
    </li>`).join('') || '<li><span></span><span class="t silencio">Sin mensajes.</span><span></span></li>';
}

$('#b-siguiente').addEventListener('click', async () => {
  await cargarCola();
  const sig = cola.find((m) => !m.revelado && m.id !== juego.mensaje_id) ?? (juego.fase !== 'votar' ? null : undefined);
  if (!sig) { log(juego.ronda === 1 ? 'Ronda 1 terminada. Abre la escritura.' : 'No quedan mensajes. Ve al final.'); return; }
  await host('votar', juego.ronda, sig.id, SEG_VOTO);
  log(`Votando el mensaje ${cola.indexOf(sig) + 1} de ${cola.length}.`);
});

$('#b-revelar').addEventListener('click', () => {
  if (!juego.mensaje_id) { log('No hay mensaje en pantalla.', true); return; }
  reveladoAuto = juego.mensaje_id;
  host('revelar', juego.ronda, juego.mensaje_id);
});

$('#b-escribir').addEventListener('click', async () => {
  await host('escribir', 2, null, 90);
  log('Escritura abierta por 90 segundos.');
});

$('#b-ronda2').addEventListener('click', async () => {
  const [{ data: estafas }, { data: reales }] = await Promise.all([
    sb.from('mensajes').select('id').eq('origen', 'jugador').eq('ronda', 2).eq('cazado', false),
    sb.from('mensajes').select('id').eq('origen', 'sistema').eq('ronda', 2),
  ]);
  const ids = barajar([...barajar(estafas ?? []).slice(0, MAX_ESTAFAS_R2), ...(reales ?? [])].map((m) => m.id));
  localStorage.setItem(LLAVE_COLA, JSON.stringify(ids));
  if (!ids.length) { log('No hay mensajes para la ronda 2.', true); return; }
  await host('votar', 2, ids[0], SEG_VOTO);
  log(`Ronda 2: ${(estafas ?? []).length} estafas de la sala (máximo ${MAX_ESTAFAS_R2}) y ${(reales ?? []).length} reales.`);
});

$('#b-final').addEventListener('click', () => host('final', juego.ronda, null));

async function reiniciar(borrar) {
  if (!confirm(borrar ? '¿Reiniciar y borrar a todos los jugadores?' : '¿Reiniciar la partida? Se borran votos y estafas.')) return;
  const { error } = await sb.rpc('reiniciar', { clave, borrar_jugadores: borrar });
  if (error) { log(error.message, true); return; }
  localStorage.removeItem(LLAVE_COLA);
  reveladoAuto = null;
  log('Partida reiniciada.');
  refrescar();
}
$('#b-reiniciar').addEventListener('click', () => reiniciar(false));
$('#b-reiniciar-todo').addEventListener('click', () => reiniciar(true));

// ───── Detector ─────
const progresoModelo = (p) => { if (p.status === 'progress' && p.total) $('#modelo').textContent = `La vigía se está despertando… ${Math.round((p.loaded / p.total) * 100)} %`; };

$('#b-sembrar').addEventListener('click', async (e) => {
  const b = e.currentTarget; b.disabled = true;
  try {
    await cargarModelo(progresoModelo);
    const { data } = await sb.from('mensajes').select('id,texto').eq('origen', 'sistema').order('id');
    let n = 0;
    for (const m of data ?? []) {
      const emb = await embedding(m.texto);
      const { error } = await sb.rpc('guardar_embedding', { clave, id: m.id, emb });
      if (error) throw error;
      $('#modelo').textContent = `Sembrando ${++n}/${data.length}`;
    }
    $('#modelo').textContent = `Listo: ${n} embeddings en pgvector.`;
  } catch (err) { console.error(err); $('#modelo').textContent = `Error: ${err.message}`; }
  b.disabled = false;
});

$('#umbral').addEventListener('input', (e) => { $('#umbral-v').textContent = Number(e.target.value).toFixed(2).replace('.', ','); });
$('#umbral').addEventListener('change', async (e) => {
  const { error } = await sb.rpc('ajustar_umbral', { clave, umbral: Number(e.target.value) });
  log(error ? error.message : `Umbral en ${pct(Number(e.target.value))}.`, !!error);
});

$('#b-probar').addEventListener('click', async () => {
  const t = $('#prueba').value.trim();
  if (!t) return;
  $('#r-prueba').textContent = 'Calculando…';
  await cargarModelo(progresoModelo);
  const { data, error } = await sb.rpc('cazar', { emb: await embedding(t) });
  if (error) { $('#r-prueba').textContent = error.message; return; }
  const r = data?.[0];
  $('#r-prueba').innerHTML = r
    ? `${pct(r.similitud)} parecido a <strong>${esc(r.patron)}</strong>: ${r.similitud >= juego.umbral ? '<span class="estafa-c">cazado</span>' : '<span class="real-c">entraría</span>'}`
    : 'No hay embeddings sembrados todavía.';
});

iniciar();
