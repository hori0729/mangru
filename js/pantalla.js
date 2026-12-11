import { sb, $, esc, pct, sesion, sincronizarReloj, segundosRestantes, leerJuego, leerMensaje,
  contarVotos, escuchar, icono, burbuja } from './comun.js';

let juego = null;
let mensaje = null;
let claveRender = '';
let reloj = null;
const alias = new Map();
let posiciones = new Map();

const VISTAS = ['lobby', 'juego', 'escribir', 'final'];
const mostrar = (v) => VISTAS.forEach((n) => { $(`#v-${n}`).hidden = n !== v; });

$('#pastilla').innerHTML = `${icono.vector}<span>Search embeddings · pgvector</span>`;
const urlJugador = new URL('sala.html', location.href).href;
$('#url').textContent = urlJugador.replace(/^https?:\/\//, '').replace(/\/$/, '');
$('#qr').src = `https://api.qrserver.com/v1/create-qr-code/?size=500x500&margin=0&data=${encodeURIComponent(urlJugador)}`;

// Agrupa ráfagas de eventos Realtime (muchos votos a la vez) en una sola consulta.
const pendientes = new Map();
const programar = (fn, ms = 250) => {
  if (pendientes.has(fn)) return;
  pendientes.set(fn, setTimeout(() => { pendientes.delete(fn); fn(); }, ms));
};

async function iniciar() {
  try { await sesion(); } catch (e) { console.error(e); $('#conectados').textContent = 'No se pudo conectar'; return; }
  sincronizarReloj();
  await cargarJugadores();
  escuchar('pantalla', ['juego', 'jugadores', 'votos', 'mensajes'], alEvento, { sondeo: 3000 });
  refrescar();
}

function alEvento(ev) {
  const fase = juego?.fase;
  if (ev.tabla === 'juego' || ev.tabla === '*') refrescar();
  if (ev.tabla === 'jugadores' || ev.tipo === 'sondeo') programar(cargarJugadores, 300);
  if ((ev.tabla === 'votos' || ev.tipo === 'sondeo') && (fase === 'votar' || fase === 'revelar')) {
    programar(actualizarVotos);
    if (fase === 'revelar') programar(cargarRanking, 400);
  }
  if ((ev.tabla === 'mensajes' || ev.tipo === 'sondeo') && fase === 'escribir') programar(cargarEscritura);
}

// ───── Jugadores ─────
async function cargarJugadores() {
  const { data } = await sb.from('jugadores').select('id,alias,creado').order('creado');
  const lista = data ?? [];
  const nuevos = lista.filter((j) => !alias.has(j.id));
  const primera = alias.size === 0;
  lista.forEach((j) => alias.set(j.id, j.alias));
  $('#n-jugadores').textContent = lista.length;
  $('#conectados').textContent = `${lista.length} ${lista.length === 1 ? 'jugador' : 'jugadores'}`;
  const ul = $('#nombres');
  if (primera || ul.children.length > lista.length) {
    ul.innerHTML = lista.slice(-60).map((j) => `<li>${esc(j.alias)}</li>`).join('');
  } else {
    for (const j of nuevos) {
      const li = document.createElement('li');
      li.className = 'nuevo'; li.textContent = j.alias;
      ul.append(li);
    }
  }
}

// ───── Estado ─────
async function refrescar() {
  try { juego = await leerJuego(); } catch { return; }
  const clave = [juego.fase, juego.ronda, juego.mensaje_id, juego.termina].join('|');
  if (clave === claveRender) return;
  claveRender = clave;
  clearInterval(reloj);
  ({ lobby, votar, revelar, escribir, final }[juego.fase] ?? lobby)();
}

function lobby() { mostrar('lobby'); cargarJugadores(); }

function iniciarReloj(el) {
  const tic = () => {
    const s = segundosRestantes(juego.termina);
    el.textContent = s;
    el.classList.toggle('urgente', s <= 3);
    if (s <= 0) clearInterval(reloj);
  };
  tic();
  reloj = setInterval(tic, 250);
}

async function prepararMensaje() {
  mensaje = await leerMensaje(juego.mensaje_id);
  if (!mensaje) { lobby(); return false; }
  mostrar('juego');
  $('#ronda-t').textContent = juego.ronda === 2 ? 'Ronda 2 · ¿quién de la sala lo escribió?' : 'Ronda 1 · ¿Estafa o real?';
  $('#mensaje').innerHTML = burbuja(mensaje, { haz: true });
  return true;
}

async function votar() {
  if (!(await prepararMensaje())) return;
  $('#veredicto').hidden = true;
  $('#mascota-juego').src = 'assets/pensando.webp';
  iniciarReloj($('#reloj'));
  actualizarVotos();
  cargarRanking();
}

async function revelar() {
  if (!(await prepararMensaje())) return;
  $('#reloj').textContent = '';
  const v = $('#veredicto');
  const sello = mensaje.es_estafa
    ? `<span class="sello estafa-c">Estafa</span>`
    : `<span class="sello real-c">Real</span>`;
  let detalle = '';
  const { estafa, real } = await actualizarVotos();
  if (mensaje.origen === 'jugador') {
    detalle = `<p class="detector">Lo escribió <strong>${esc(alias.get(mensaje.autor) ?? 'alguien de la sala')}</strong> y cayeron <strong>${real}</strong>.
      <small>Detector pgvector: se parece un ${pct(mensaje.similitud)} a «${esc(mensaje.patron)}»</small></p>`;
  } else if (mensaje.es_estafa) {
    detalle = `<p class="detector">Patrón: <strong>${esc(mensaje.patron ?? 'estafa conocida')}</strong>. ${estafa} lo detectaron, ${real} cayeron.</p>`;
  } else {
    detalle = `<p class="detector">Mensaje legítimo: sin enlaces raros ni urgencia por pagar. ${real} acertaron.</p>`;
  }
  v.innerHTML = `${sello}${detalle}`;
  v.hidden = false;
  $('#mascota-juego').src = mensaje.es_estafa ? 'assets/acceso-denegado.webp' : 'assets/mascota-frente.webp';
  setTimeout(cargarRanking, 500);
}

async function actualizarVotos() {
  if (!mensaje) return { estafa: 0, real: 0, total: 0 };
  const c = await contarVotos(mensaje.id);
  $('#n-estafa').textContent = c.estafa;
  $('#n-real').textContent = c.real;
  const pista = $('.pista');
  pista.classList.toggle('vacia', c.total === 0);
  const pe = c.total ? (c.estafa / c.total) * 100 : 50;
  $('#b-estafa').style.width = `${pe}%`;
  $('#b-real').style.width = `${100 - pe}%`;
  return c;
}

async function cargarRanking() {
  const { data } = await sb.from('ranking').select('id,alias,puntos').limit(5);
  const lista = data ?? [];
  const ol = $('#ranking');
  if (!lista.length) { ol.innerHTML = '<li class="vacio">Todavía no hay puntos.</li>'; return; }
  const nuevas = new Map(lista.map((r, i) => [r.id, i]));
  ol.innerHTML = lista.map((r, i) => {
    const antes = posiciones.get(r.id);
    const sube = antes === undefined || antes > i;
    return `<li class="${sube && posiciones.size ? 'sube' : ''}"><span class="n">${i + 1}</span><span class="a">${esc(r.alias)}</span><span class="p">${r.puntos}</span></li>`;
  }).join('');
  posiciones = nuevas;
}

// ───── Ronda 2: escritura ─────
function escribir() {
  mostrar('escribir');
  $('#umbral-t').textContent = pct(juego.umbral);
  iniciarReloj($('#reloj-e'));
  cargarEscritura();
}

async function cargarEscritura() {
  const { data } = await sb.from('mensajes').select('id,autor,cazado,similitud,patron,creado')
    .eq('origen', 'jugador').eq('ronda', 2).order('creado', { ascending: false });
  const lista = data ?? [];
  $('#n-enviadas').textContent = lista.filter((m) => !m.cazado).length;
  $('#n-cazadas').textContent = lista.filter((m) => m.cazado).length;
  $('#cazadas').innerHTML = lista.slice(0, 5).map((m) => {
    const quien = esc(alias.get(m.autor) ?? 'Alguien');
    return m.cazado
      ? `<li><strong>¡Cazado!</strong> ${quien}: un ${pct(m.similitud)} igual a «${esc(m.patron)}»</li>`
      : `<li class="entra"><strong>Entró</strong> la estafa de ${quien}</li>`;
  }).join('');
  const reciente = lista[0] && lista[0].cazado && Date.now() - new Date(lista[0].creado).getTime() < 6000;
  $('#mascota-e').src = reciente ? 'assets/acceso-denegado.webp' : 'assets/pensando.webp';
}

// ───── Final ─────
async function final() {
  mostrar('final');
  const { data } = await sb.from('ranking').select('id,alias,puntos').limit(3);
  const top = data ?? [];
  $('#podio').innerHTML = top.map((r, i) => `
    <div class="escalon p${i + 1}">
      <span class="a">${esc(r.alias)}</span>
      <span class="p">${r.puntos} pts</span>
      <div class="bloque">${i + 1}</div>
    </div>`).join('') || '<p class="silencio">Nadie sumó puntos.</p>';
  const { data: mejores } = await sb.from('estafas_reveladas').select('*').limit(1);
  const m = mejores?.[0];
  $('#mejor').innerHTML = m && m.cayeron > 0
    ? `<h3>${icono.mascara}Mejor estafador: ${esc(m.alias)}</h3>
       <p>Engañó a <strong>${m.cayeron}</strong> ${m.cayeron === 1 ? 'persona' : 'personas'} y el detector solo lo vio un ${pct(m.similitud)} parecido a «${esc(m.patron)}».</p>
       <div style="margin-top:1rem">${burbuja({ ...m, canal: 'sms' })}</div>`
    : `<h3>${icono.escudo}La sala no cayó con ninguna estafa</h3><p>La vigía está orgullosa.</p>`;
}

iniciar();
