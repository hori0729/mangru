import { sb, $, esc, sesion, sincronizarReloj, ahora, escuchar, icono, burbuja } from './comun.js';

const VISTAS = ['cargando', 'inicio', 'espera', 'cuenta', 'juego', 'fin'];
const mostrar = (v) => VISTAS.forEach((n) => { $(`#v-${n}`).hidden = n !== v; });
const LLAVE_ALIAS = 'mangru-alias-duelo';

let yo = null;
let duelo = null;
let respuestas = [];
let mensajes = new Map();
let enviando = false;
let tPregunta = 0;
let mostrado = null;
let relojCuenta = null;

$('.voto.estafa').innerHTML = `${icono.alerta}<span>Estafa</span>`;
$('.voto.real').innerHTML = `${icono.check}<span>Real</span>`;

const puntos = (jugador) => respuestas.filter((r) => r.jugador === jugador)
  .reduce((s, r) => s + (r.acierto ? 100 + Math.max(0, 50 - Math.floor(r.ms / 200)) : 0), 0);
const hechas = (jugador) => respuestas.filter((r) => r.jugador === jugador).length;
const rivalId = () => (duelo.creador === yo ? duelo.rival : duelo.creador);
const nombre = (id) => (id === duelo.creador ? duelo.alias_creador : duelo.alias_rival) ?? 'Rival';

async function iniciar() {
  try { yo = (await sesion()).user.id; } catch (e) {
    console.error(e); $('#v-cargando p').textContent = 'No pudimos conectar. Recarga la página.'; return;
  }
  sincronizarReloj();
  try { $('#alias').value = localStorage.getItem(LLAVE_ALIAS) || ''; } catch {}
  const sala = new URLSearchParams(location.search).get('sala');
  if (sala) {
    const { data } = await sb.from('duelos').select('creador,rival').eq('codigo', sala.toUpperCase()).maybeSingle();
    if (data && (data.creador === yo || data.rival === yo)) return entrar(sala.toUpperCase());
    $('#codigo').value = sala.toUpperCase();
    $('#b-crear').hidden = true;
    $('.o').hidden = true;
    $('#b-unirse').className = 'boton';
    $('#b-unirse').textContent = 'Entrar al duelo';
  }
  mostrar('inicio');
}

function aliasValido() {
  const a = $('#alias').value.trim();
  if (a.length < 2) { $('#e-inicio').textContent = 'Escribe tu nombre (mínimo 2 letras).'; return null; }
  try { localStorage.setItem(LLAVE_ALIAS, a); } catch {}
  return a;
}

$('#f-inicio').addEventListener('submit', async (e) => {
  e.preventDefault();
  if ($('#b-crear').hidden) return $('#b-unirse').click();
  const alias = aliasValido(); if (!alias) return;
  $('#b-crear').disabled = true;
  const { data, error } = await sb.rpc('crear_duelo', { alias });
  $('#b-crear').disabled = false;
  if (error) { $('#e-inicio').textContent = error.message; return; }
  entrar(data);
});

$('#b-unirse').addEventListener('click', async () => {
  const alias = aliasValido(); if (!alias) return;
  const codigo = $('#codigo').value.trim().toUpperCase();
  if (codigo.length !== 4) { $('#e-inicio').textContent = 'El código tiene 4 letras.'; return; }
  $('#b-unirse').disabled = true;
  const { error } = await sb.rpc('unirse_duelo', { codigo, alias });
  $('#b-unirse').disabled = false;
  if (error) { $('#e-inicio').textContent = error.message; return; }
  entrar(codigo);
});

let espera = null;
const programar = () => { clearTimeout(espera); espera = setTimeout(refrescar, 150); };

function entrar(codigo) {
  history.replaceState(null, '', `duelo.html?sala=${codigo}`);
  duelo = { codigo };
  escuchar('duelo', ['duelos', 'duelo_respuestas'], programar, { sondeo: 2000 });
  refrescar();
}

async function refrescar() {
  const [{ data: d }, { data: r }] = await Promise.all([
    sb.from('duelos').select('*').eq('codigo', duelo.codigo).single(),
    sb.from('duelo_respuestas').select('jugador,mensaje_id,acierto,ms').eq('codigo', duelo.codigo),
  ]);
  if (!d) return;
  duelo = d; respuestas = r ?? [];
  if (mensajes.size !== duelo.mensajes.length) {
    const { data: ms } = await sb.from('mensajes').select('id,texto,remitente,canal,es_estafa').in('id', duelo.mensajes);
    mensajes = new Map((ms ?? []).map((m) => [m.id, m]));
  }
  pintar();
}

function pintar() {
  if (!duelo.empieza) {
    if (duelo.creador !== yo) return mostrar('cargando');
    const url = new URL(`duelo.html?sala=${duelo.codigo}`, location.href).href;
    const qr = `https://api.qrserver.com/v1/create-qr-code/?size=400x400&margin=0&data=${encodeURIComponent(url)}`;
    if ($('#qr').src !== qr) $('#qr').src = qr;
    $('#codigo-g').textContent = duelo.codigo;
    return mostrar('espera');
  }
  const falta = new Date(duelo.empieza).getTime() - ahora();
  if (falta > 0) return cuentaRegresiva();
  const total = duelo.mensajes.length;
  const mias = hechas(yo);
  marcador();
  if (mias >= total) return fin();
  if (enviando) return;
  const id = duelo.mensajes[mias];
  if (mostrado !== id) {
    mostrado = id;
    mostrar('juego');
    $('#paso').textContent = `Mensaje ${mias + 1} de ${total}`;
    $('#mensaje').innerHTML = burbuja(mensajes.get(id));
    $('#feedback').textContent = '';
    $('#botones').querySelectorAll('.voto').forEach((b) => { b.disabled = false; b.setAttribute('aria-pressed', 'false'); });
    $('#botones').classList.remove('elegido');
    tPregunta = performance.now();
  }
}

function cuentaRegresiva() {
  mostrar('cuenta');
  $('#vs').textContent = `${duelo.alias_creador} vs ${duelo.alias_rival}`;
  clearInterval(relojCuenta);
  relojCuenta = setInterval(() => {
    const s = Math.ceil((new Date(duelo.empieza).getTime() - ahora()) / 1000);
    $('#cuenta').textContent = Math.max(s, 0) || '¡Ya!';
    if (s <= 0) { clearInterval(relojCuenta); setTimeout(pintar, 400); }
  }, 100);
}

function marcador() {
  const total = duelo.mensajes.length;
  const r = rivalId();
  $('#m-yo').textContent = `${nombre(yo)} (tú)`;
  $('#p-yo').textContent = puntos(yo);
  $('#b-yo').style.width = `${(hechas(yo) / total) * 100}%`;
  $('#m-rival').textContent = nombre(r);
  $('#p-rival').textContent = puntos(r);
  $('#b-rival').style.width = `${(hechas(r) / total) * 100}%`;
}

$('#botones').addEventListener('click', async (e) => {
  const b = e.target.closest('.voto');
  if (!b || b.disabled || enviando) return;
  enviando = true;
  const ms = Math.round(performance.now() - tPregunta);
  const diceEstafa = b.dataset.estafa === 'true';
  const id = mostrado;
  $('#botones').classList.add('elegido');
  $('#botones').querySelectorAll('.voto').forEach((x) => { x.disabled = true; x.setAttribute('aria-pressed', String(x === b)); });
  navigator.vibrate?.(30);
  const { error } = await sb.from('duelo_respuestas').insert({ codigo: duelo.codigo, mensaje_id: id, dice_estafa: diceEstafa, ms });
  if (error) console.error(error);
  const { data } = await sb.from('duelo_respuestas').select('acierto').eq('codigo', duelo.codigo).eq('jugador', yo).eq('mensaje_id', id).maybeSingle();
  const m = mensajes.get(id);
  $('#feedback').innerHTML = data?.acierto
    ? `<span class="real-c">¡Bien! +${100 + Math.max(0, 50 - Math.floor(ms / 200))}</span>`
    : `<span class="estafa-c">Caíste: era ${m.es_estafa ? 'estafa' : 'real'}</span>`;
  setTimeout(async () => { enviando = false; await refrescar(); }, 1100);
});

function fin() {
  mostrar('fin');
  const r = rivalId();
  const total = duelo.mensajes.length;
  const pYo = puntos(yo), pR = puntos(r);
  const rivalListo = hechas(r) >= total;
  const filas = [[yo, `${nombre(yo)} (tú)`], [r, nombre(r)]].map(([id, n]) => {
    const ac = respuestas.filter((x) => x.jugador === id && x.acierto).length;
    return `<div class="tarjeta fila-r"><span>${esc(n)} · ${ac}/${total} aciertos</span><strong>${puntos(id)}</strong></div>`;
  }).join('');
  $('#tabla').innerHTML = filas;
  if (!rivalListo) {
    $('#img-fin').src = 'assets/pensando.webp';
    $('#t-fin').textContent = 'Terminaste';
    $('#d-fin').textContent = `Esperando a que ${nombre(r)} responda (${hechas(r)}/${total})…`;
    return;
  }
  const gane = pYo > pR, empate = pYo === pR;
  $('#img-fin').src = empate ? 'assets/mascota-frente.webp' : gane ? 'assets/home-sentada.webp' : 'assets/acceso-denegado.webp';
  $('#t-fin').textContent = empate ? 'Empate' : gane ? '¡Ganaste el duelo!' : `Ganó ${nombre(r)}`;
  $('#d-fin').textContent = empate ? 'Mismo puntaje. La vigía pide revancha.' : gane ? 'Detectas estafas mejor que tu rival.' : 'Revisa remitentes y enlaces antes de confiar.';
}

iniciar();
