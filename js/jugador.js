import { sb, $, esc, pct, sesion, sincronizarReloj, segundosRestantes, cargarModelo, embedding,
  leerJuego, leerMensaje, escuchar, icono, burbuja } from './comun.js';

let yo = null;
let alias = null;
let juego = null;
let mensaje = null;
let claveRender = '';
let reloj = null;
let modeloListo = false;

const VISTAS = ['cargando', 'alias', 'lobby', 'votar', 'revelar', 'escribir', 'resultado', 'final'];
const mostrar = (v) => VISTAS.forEach((n) => { $(`#v-${n}`).hidden = n !== v; });

// ───── Botones y textos fijos ─────
$('.voto.estafa').innerHTML = `${icono.alerta}<span>Estafa</span>`;
$('.voto.real').innerHTML = `${icono.check}<span>Real</span>`;
$('#b-estafa').innerHTML = `${icono.enviar}<span>Enviar mi estafa</span>`;

// ───── Entrada ─────
async function iniciar() {
  try {
    const s = await sesion();
    yo = s.user.id;
  } catch (e) {
    $('#v-cargando p').textContent = 'No pudimos entrar al juego. Recarga la página en unos segundos.';
    console.error(e);
    return;
  }
  sincronizarReloj();
  const { data } = await sb.from('jugadores').select('alias').eq('id', yo).maybeSingle();
  if (data) { alias = data.alias; listo(); } else { mostrar('alias'); $('#alias').focus(); }
}

$('#f-alias').addEventListener('submit', async (e) => {
  e.preventDefault();
  const valor = $('#alias').value.trim();
  if (valor.length < 2) { $('#e-alias').textContent = 'Usa al menos 2 caracteres.'; return; }
  const boton = e.submitter; boton.disabled = true;
  const { error } = await sb.from('jugadores').upsert({ id: yo, alias: valor });
  boton.disabled = false;
  if (error) { $('#e-alias').textContent = 'No pudimos guardar tu nombre. Prueba otra vez.'; console.error(error); return; }
  alias = valor; listo();
});

function listo() {
  $('#yo').textContent = alias;
  escuchar('jugador', ['juego'], () => refrescar());
  refrescar();
  // Precarga el detector en segundo plano para que la ronda 2 sea instantánea.
  setTimeout(() => precargarModelo(), 1500);
}

function precargarModelo() {
  const progreso = {};
  cargarModelo((p) => {
    if (p.status === 'progress' && p.total) {
      progreso[p.file] = p.loaded / p.total;
      const v = Object.values(progreso);
      $('#modelo').textContent = `La vigía se está despertando… ${Math.round((v.reduce((a, b) => a + b, 0) / v.length) * 100)} %`;
    }
  }).then(() => { modeloListo = true; $('#modelo').textContent = 'Detector listo'; })
    .catch((e) => { $('#modelo').textContent = 'El detector no cargó. Se reintentará al enviar.'; console.error(e); });
}

// ───── Estado del juego ─────
async function refrescar() {
  try { juego = await leerJuego(); } catch { return; }
  const clave = [juego.fase, juego.ronda, juego.mensaje_id, juego.termina].join('|');
  if (clave === claveRender) return;
  claveRender = clave;
  clearInterval(reloj);
  ({ lobby, votar, revelar, escribir, final }[juego.fase] ?? lobby)();
}

function lobby() { mostrar('lobby'); }

function iniciarReloj(el, alTerminar) {
  const tic = () => {
    const s = segundosRestantes(juego.termina);
    el.textContent = s;
    el.classList.toggle('urgente', s <= 3);
    if (s <= 0) { clearInterval(reloj); alTerminar?.(); }
  };
  tic();
  reloj = setInterval(tic, 250);
}

async function votar() {
  mensaje = await leerMensaje(juego.mensaje_id);
  if (!mensaje) return lobby();
  mostrar('votar');
  $('#ronda-voto').textContent = juego.ronda === 2 ? 'Ronda 2 · estafas de la sala' : 'Ronda 1 · ¿estafa o real?';
  $('#mensaje-voto').innerHTML = burbuja(mensaje);
  const caja = $('#botones-voto');
  caja.classList.remove('elegido', 'cerrado');
  caja.querySelectorAll('.voto').forEach((b) => { b.disabled = false; b.setAttribute('aria-pressed', 'false'); });
  $('#estado-voto').textContent = 'Elige antes de que se acabe el tiempo.';

  if (mensaje.autor === yo) {
    caja.classList.add('cerrado');
    caja.querySelectorAll('.voto').forEach((b) => { b.disabled = true; });
    $('#estado-voto').textContent = 'Es tu estafa. Mira cuántos caen.';
  } else {
    const { data } = await sb.from('votos').select('dice_estafa').eq('mensaje_id', mensaje.id).eq('jugador', yo).maybeSingle();
    if (data) marcarVoto(data.dice_estafa);
  }
  iniciarReloj($('#reloj-voto'), () => {
    caja.classList.add('cerrado');
    caja.querySelectorAll('.voto').forEach((b) => { b.disabled = true; });
    if (mensaje.autor !== yo) $('#estado-voto').textContent = 'Se acabó el tiempo. Mira la pantalla grande.';
  });
}

function marcarVoto(diceEstafa) {
  const caja = $('#botones-voto');
  caja.classList.add('elegido');
  caja.querySelectorAll('.voto').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.estafa === String(diceEstafa))));
  $('#estado-voto').textContent = `Votaste ${diceEstafa ? 'Estafa' : 'Real'}. Puedes cambiarlo mientras corre el reloj.`;
}

$('#botones-voto').addEventListener('click', async (e) => {
  const b = e.target.closest('.voto');
  if (!b || b.disabled || !mensaje) return;
  const diceEstafa = b.dataset.estafa === 'true';
  marcarVoto(diceEstafa);
  navigator.vibrate?.(30);
  const { error } = await sb.from('votos').upsert(
    { jugador: yo, mensaje_id: mensaje.id, dice_estafa: diceEstafa },
    { onConflict: 'jugador,mensaje_id' });
  if (error) { $('#estado-voto').textContent = 'La votación ya se cerró.'; console.error(error); }
});

async function revelar() {
  mensaje = await leerMensaje(juego.mensaje_id);
  if (!mensaje) return lobby();
  mostrar('revelar');
  const img = $('#img-revelar');
  $('#mensaje-revelar').innerHTML = burbuja(mensaje);
  const era = mensaje.es_estafa ? 'Era una estafa.' : 'Era un mensaje real.';

  if (mensaje.autor === yo) {
    const { data } = await sb.from('votos').select('dice_estafa').eq('mensaje_id', mensaje.id);
    const cayeron = (data ?? []).filter((v) => !v.dice_estafa).length;
    img.src = cayeron ? 'assets/home-sentada.webp' : 'assets/acceso-denegado.webp';
    $('#t-revelar').textContent = cayeron ? `Engañaste a ${cayeron}` : 'Nadie cayó';
    $('#d-revelar').textContent = cayeron ? `+${cayeron * 150} puntos por tu estafa.` : 'La sala te descubrió. Sin puntos esta vez.';
    return;
  }
  const { data: voto } = await sb.from('votos').select('dice_estafa').eq('mensaje_id', mensaje.id).eq('jugador', yo).maybeSingle();
  if (!voto) {
    img.src = 'assets/pensando.webp';
    $('#t-revelar').textContent = 'No alcanzaste a votar';
    $('#d-revelar').textContent = era;
  } else if (voto.dice_estafa === mensaje.es_estafa) {
    img.src = 'assets/mascota-frente.webp';
    $('#t-revelar').innerHTML = `<span class="real-c">¡Acertaste! +100</span>`;
    $('#d-revelar').textContent = era;
  } else {
    img.src = 'assets/acceso-denegado.webp';
    $('#t-revelar').innerHTML = `<span class="estafa-c">Caíste</span>`;
    $('#d-revelar').textContent = mensaje.es_estafa ? 'Era una estafa. Revisa el remitente y el enlace.' : 'Era un mensaje real.';
  }
}

async function escribir() {
  const { data } = await sb.from('mensajes').select('id,similitud,patron')
    .eq('autor', yo).eq('ronda', 2).eq('cazado', false).maybeSingle();
  if (data) return mostrarAceptada(data);
  mostrar('escribir');
  $('#e-estafa').textContent = '';
  if (!modeloListo && !$('#modelo').textContent) precargarModelo();
  iniciarReloj($('#reloj-escribir'), () => {
    $('#b-estafa').disabled = true;
    $('#e-estafa').textContent = 'Se acabó el tiempo de escritura.';
  });
  $('#b-estafa').disabled = false;
}

$('#texto').addEventListener('input', (e) => { $('#cuenta').textContent = `${e.target.value.length}/280`; });

$('#f-estafa').addEventListener('submit', async (e) => {
  e.preventDefault();
  const texto = $('#texto').value.trim();
  const remitente = $('#remitente').value.trim();
  if (texto.length < 10) { $('#e-estafa').textContent = 'Escribe al menos 10 caracteres.'; return; }
  const b = $('#b-estafa');
  b.disabled = true;
  b.querySelector('span').textContent = modeloListo ? 'La vigía está leyendo…' : 'Despertando a la vigía…';
  $('#e-estafa').textContent = '';
  try {
    const emb = await embedding(texto);
    modeloListo = true;
    const { data, error } = await sb.rpc('enviar_estafa', { texto, remitente, emb });
    if (error) throw error;
    if (data.cazado) mostrarCazada(data); else mostrarAceptada(data);
  } catch (err) {
    console.error(err);
    $('#e-estafa').textContent = err.message?.includes('cerrada') ? 'La escritura ya se cerró.' : (err.message || 'No se pudo enviar. Prueba otra vez.');
  } finally {
    b.disabled = false;
    b.querySelector('span').textContent = 'Enviar mi estafa';
  }
});

function mostrarCazada(r) {
  mostrar('resultado');
  $('#img-resultado').src = 'assets/acceso-denegado.webp';
  $('#t-resultado').innerHTML = `<span class="estafa-c">¡Cazado!</span>`;
  $('#d-resultado').innerHTML = `Tu mensaje es un ${pct(r.similitud)} igual a <strong>${esc(r.patron)}</strong>. Cámbiale el enfoque y vuelve a intentarlo.`;
  $('#b-otra').hidden = false;
}

function mostrarAceptada(r) {
  mostrar('resultado');
  $('#img-resultado').src = 'assets/pensando.webp';
  $('#t-resultado').textContent = 'Tu estafa entró al juego';
  $('#d-resultado').innerHTML = r.patron
    ? `El detector la vio solo un ${pct(r.similitud)} parecida a <strong>${esc(r.patron)}</strong>. Ahora espera a ver quién cae.`
    : 'Ahora espera a ver quién cae.';
  $('#b-otra').hidden = true;
}

$('#b-otra').addEventListener('click', () => { mostrar('escribir'); $('#texto').focus(); });

async function final() {
  mostrar('final');
  const { data } = await sb.from('ranking').select('id,puntos');
  const lista = data ?? [];
  const i = lista.findIndex((r) => r.id === yo);
  $('#puesto').textContent = i >= 0 ? `#${i + 1}` : '—';
  $('#d-final').textContent = i >= 0 ? `${lista[i].puntos} puntos de ${lista.length} jugadores.` : '';
}

iniciar();
