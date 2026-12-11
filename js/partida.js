import { sb, $, esc, sesion, sincronizarReloj, ahora, escuchar, icono, burbuja } from './comun.js';

const VISTAS = ['cargando', 'inicio', 'lobby', 'cuenta', 'juego', 'fin'];
const mostrar = (v) => VISTAS.forEach((n) => { $(`#v-${n}`).hidden = n !== v; });
const LLAVE_ALIAS = 'mangru-alias';

let yo = null;
let partida = null;
let jugadores = [];
let respuestas = [];
let mensajes = new Map();
let enviando = false;
let tPregunta = 0;
let mostrado = null;
let relojCuenta = null;

$('.voto.estafa').innerHTML = `${icono.alerta}<span>Estafa</span>`;
$('.voto.real').innerHTML = `${icono.check}<span>Real</span>`;

const bono = (ms) => Math.max(0, 50 - Math.floor(ms / 200));
const puntos = (id) => respuestas.filter((r) => r.jugador === id).reduce((s, r) => s + (r.acierto ? 100 + bono(r.ms) : 0), 0);
const hechas = (id) => respuestas.filter((r) => r.jugador === id).length;
const aciertos = (id) => respuestas.filter((r) => r.jugador === id && r.acierto).length;
const ranking = () => jugadores.map((j) => ({ ...j, puntos: puntos(j.jugador) }))
  .sort((a, b) => b.puntos - a.puntos || hechas(b.jugador) - hechas(a.jugador));
const soyAdmin = () => partida?.admin === yo;

async function iniciar() {
  mostrar('inicio');
  try { yo = (await sesion()).user.id; } catch (e) {
    console.error(e); $('#e-inicio').textContent = 'Conectando… si tarda, recarga la página.'; return;
  }
  sincronizarReloj();
  try { $('#alias').value = localStorage.getItem(LLAVE_ALIAS) || ''; } catch {}
  const codigo = (new URLSearchParams(location.search).get('p') || '').toUpperCase();
  if (codigo) {
    const { data } = await sb.from('partida_jugadores').select('jugador').eq('codigo', codigo).eq('jugador', yo).maybeSingle();
    if (data) return entrar(codigo);
    $('#codigo').value = codigo;
    $('#sub-inicio').textContent = `Te invitaron a la partida ${codigo}. Escribe tu nombre y entra.`;
    $('#b-principal').textContent = 'Entrar a la partida';
    $('#separador').hidden = true;
    $('#bloque-unirse').hidden = true;
  }
  mostrar('inicio');
  if (!$('#alias').value) $('#alias').focus();
}

function aliasValido() {
  const a = $('#alias').value.trim();
  if (a.length < 2) { $('#e-inicio').textContent = 'Escribe tu nombre (mínimo 2 letras).'; $('#alias').focus(); return null; }
  try { localStorage.setItem(LLAVE_ALIAS, a); } catch {}
  return a;
}

async function unirse(codigo) {
  const alias = aliasValido(); if (!alias) return;
  if (codigo.length !== 4) { $('#e-inicio').textContent = 'El código tiene 4 letras.'; return; }
  const { error } = await sb.rpc('unirse_partida', { codigo, alias });
  if (error) { $('#e-inicio').textContent = error.message; return; }
  entrar(codigo);
}

$('#f-inicio').addEventListener('submit', async (e) => {
  e.preventDefault();
  $('#e-inicio').textContent = '';
  const b = $('#b-principal'); b.disabled = true;
  if ($('#bloque-unirse').hidden) { await unirse($('#codigo').value.trim().toUpperCase()); b.disabled = false; return; }
  const alias = aliasValido(); if (!alias) { b.disabled = false; return; }
  const { data, error } = await sb.rpc('crear_partida', { alias });
  b.disabled = false;
  if (error) { $('#e-inicio').textContent = error.message; return; }
  entrar(data);
});

$('#b-unirse').addEventListener('click', () => unirse($('#codigo').value.trim().toUpperCase()));

let espera = null;
const programar = () => { clearTimeout(espera); espera = setTimeout(refrescar, 150); };

function entrar(codigo) {
  history.replaceState(null, '', `?p=${codigo}`);
  partida = { codigo };
  escuchar('partida', ['partidas', 'partida_jugadores', 'partida_respuestas'], programar, { sondeo: 2500 });
  refrescar();
}

async function refrescar() {
  const c = partida.codigo;
  const [{ data: p }, { data: js }, { data: rs }] = await Promise.all([
    sb.from('partidas').select('*').eq('codigo', c).single(),
    sb.from('partida_jugadores').select('jugador,alias,creado').eq('codigo', c).order('creado'),
    sb.from('partida_respuestas').select('jugador,mensaje_id,acierto,ms').eq('codigo', c),
  ]);
  if (!p) return;
  partida = p; jugadores = js ?? []; respuestas = rs ?? [];
  const yoJ = jugadores.find((j) => j.jugador === yo);
  $('#yo').textContent = yoJ ? `${yoJ.alias}${soyAdmin() ? ' · admin' : ''}` : '';
  if (mensajes.size !== partida.mensajes.length) {
    const { data: ms } = await sb.from('mensajes').select('id,texto,remitente,canal,es_estafa').in('id', partida.mensajes);
    mensajes = new Map((ms ?? []).map((m) => [m.id, m]));
  }
  pintar();
}

function pintar() {
  if (!partida.empieza) return lobby();
  if (new Date(partida.empieza).getTime() - ahora() > 0) return cuentaRegresiva();
  const total = partida.mensajes.length;
  const mias = hechas(yo);
  marcador();
  if (mias >= total) return fin();
  if (enviando) return;
  const id = partida.mensajes[mias];
  if (mostrado !== id) {
    mostrado = id;
    mostrar('juego');
    $('#paso').textContent = `Mensaje ${mias + 1} de ${total}`;
    $('#mensaje').innerHTML = burbuja(mensajes.get(id));
    $('#feedback').textContent = '';
    $('#botones').classList.remove('elegido');
    $('#botones').querySelectorAll('.voto').forEach((b) => { b.disabled = false; b.setAttribute('aria-pressed', 'false'); });
    tPregunta = performance.now();
  }
}

function lobby() {
  mostrar('lobby');
  const admin = jugadores.find((j) => j.jugador === partida.admin);
  $('#lobby-admin').hidden = !soyAdmin();
  $('#lobby-jugador').hidden = soyAdmin();
  $('#b-empezar').hidden = !soyAdmin();
  if (soyAdmin()) {
    const url = new URL(`./?p=${partida.codigo}`, location.href).href;
    const qr = `https://api.qrserver.com/v1/create-qr-code/?size=400x400&margin=0&data=${encodeURIComponent(url)}`;
    if ($('#qr').src !== qr) $('#qr').src = qr;
    $('#codigo-g').textContent = partida.codigo;
    $('#b-empezar').textContent = jugadores.length < 2 ? 'Empezar (espera a alguien más)' : `Empezar con ${jugadores.length} jugadores`;
  } else {
    $('#espera-admin').textContent = `Esperando que ${admin?.alias ?? 'el admin'} empiece la partida…`;
  }
  $('#n-jugadores').textContent = jugadores.length;
  $('#chips').innerHTML = jugadores.map((j) =>
    `<li class="${j.jugador === partida.admin ? 'admin' : ''}">${esc(j.alias)}${j.jugador === yo ? ' (tú)' : ''}</li>`).join('');
}

$('#b-empezar').addEventListener('click', async () => {
  const b = $('#b-empezar'); b.disabled = true;
  const { error } = await sb.rpc('empezar_partida', { codigo: partida.codigo });
  b.disabled = false;
  if (error) { alert(error.message); return; }
  refrescar();
});

function cuentaRegresiva() {
  mostrar('cuenta');
  clearInterval(relojCuenta);
  relojCuenta = setInterval(() => {
    const s = Math.ceil((new Date(partida.empieza).getTime() - ahora()) / 1000);
    $('#cuenta').textContent = s > 0 ? s : '¡Ya!';
    if (s <= 0) { clearInterval(relojCuenta); setTimeout(pintar, 300); }
  }, 100);
}

function marcador() {
  const r = ranking();
  const pos = r.findIndex((j) => j.jugador === yo) + 1;
  $('#p-yo').textContent = puntos(yo);
  $('#pos').textContent = jugadores.length > 1 ? `Vas #${pos} de ${jugadores.length}` : '';
  $('#barra').style.width = `${(hechas(yo) / partida.mensajes.length) * 100}%`;
}

$('#botones').addEventListener('click', async (e) => {
  const b = e.target.closest('.voto');
  if (!b || b.disabled || enviando) return;
  enviando = true;
  const ms = Math.round(performance.now() - tPregunta);
  const id = mostrado;
  $('#botones').classList.add('elegido');
  $('#botones').querySelectorAll('.voto').forEach((x) => { x.disabled = true; x.setAttribute('aria-pressed', String(x === b)); });
  navigator.vibrate?.(30);
  const { error } = await sb.from('partida_respuestas').insert({ codigo: partida.codigo, mensaje_id: id, dice_estafa: b.dataset.estafa === 'true', ms });
  if (error) console.error(error);
  const { data } = await sb.from('partida_respuestas').select('acierto').eq('codigo', partida.codigo).eq('jugador', yo).eq('mensaje_id', id).maybeSingle();
  const m = mensajes.get(id);
  $('#feedback').innerHTML = data?.acierto
    ? `<span class="real-c">¡Bien! +${100 + bono(ms)}</span>`
    : `<span class="estafa-c">Caíste: era ${m.es_estafa ? 'estafa' : 'real'}</span>`;
  setTimeout(async () => { enviando = false; await refrescar(); }, 1100);
});

function fin() {
  mostrar('fin');
  const total = partida.mensajes.length;
  const r = ranking();
  const todos = jugadores.every((j) => hechas(j.jugador) >= total);
  const pos = r.findIndex((j) => j.jugador === yo) + 1;
  $('#ranking').innerHTML = r.map((j, i) => `
    <li class="${j.jugador === yo ? 'yo' : ''}"><span class="n">${i + 1}</span>
      <span>${esc(j.alias)}${j.jugador === yo ? ' (tú)' : ''}<small>${aciertos(j.jugador)}/${total} aciertos${hechas(j.jugador) < total ? ` · jugando ${hechas(j.jugador)}/${total}` : ''}</small></span>
      <span class="p">${j.puntos}</span></li>`).join('');
  if (!todos) {
    $('#img-fin').src = 'assets/pensando.webp';
    $('#t-fin').textContent = 'Terminaste';
    $('#d-fin').textContent = 'Esperando a que los demás terminen. El ranking se mueve en vivo.';
    return;
  }
  $('#img-fin').src = pos === 1 ? 'assets/home-sentada.webp' : 'assets/mascota-frente.webp';
  $('#t-fin').textContent = pos === 1 ? '¡Ganaste!' : `Quedaste #${pos}`;
  if (pos === 1 && !fin.celebrado) { fin.celebrado = true; confeti(); }
  $('#d-fin').textContent = pos === 1 ? 'Eres quien mejor detecta estafas.' : `Ganó ${r[0].alias}. Revisa remitentes y enlaces antes de confiar.`;
}

$('#b-retar').addEventListener('click', async () => {
  const yoR = ranking().find((j) => j.jugador === yo);
  const texto = `Saqué ${yoR?.puntos ?? 0} puntos detectando estafas en Mangru. ¿Me ganas?`;
  const url = new URL('./', location.href).href;
  if (navigator.share) { try { await navigator.share({ title: 'Mangru · Phishing Royale', text: texto, url }); return; } catch {} }
  location.href = `https://wa.me/?text=${encodeURIComponent(texto + ' ' + url)}`;
});

// Portada: el SMS se "escribe" solo y rota entre estafas típicas
const SMS_DEMO = [
  ['AUTOPISTA-CL', 'Registra una multa impaga de $12.480. Evita el cobro judicial pagando hoy: ', 'autopista-pagos.cl'],
  ['+56 9 4432 1187', 'Hola mamá, se me cayó el celular y este es mi número nuevo. ¿Me puedes transferir? Te explico después ', ''],
  ['CORREOS-ENVIOS', 'Tu paquete está retenido por dirección incompleta. Actualiza tus datos en 24 h: ', 'envios-cl.info'],
  ['BancoSeguro', 'Tu clave dinámica vence hoy. Reactívala aquí para no perder acceso: ', 'bancoseguro-app.co'],
];
if (!matchMedia('(prefers-reduced-motion: reduce)').matches) {
  let i = 0;
  const escribir = async () => {
    if ($('#v-inicio').hidden) return setTimeout(escribir, 3000);
    const [de, txt, link] = SMS_DEMO[i++ % SMS_DEMO.length];
    $('#sms-de').textContent = de;
    const el = $('#sms-texto');
    for (let n = 0; n <= txt.length; n += 2) { el.textContent = txt.slice(0, n); await new Promise((r) => setTimeout(r, 22)); }
    el.innerHTML = `${esc(txt)}<span class="link">${esc(link)}</span>`;
    setTimeout(escribir, 2600);
  };
  setTimeout(escribir, 1800);
}

function confeti() {
  if (matchMedia('(prefers-reduced-motion: reduce)').matches) return;
  const colores = ['#c08bff', '#3ee6a8', '#ffcf6b', '#ff7b96', '#8b3fe6'];
  for (let k = 0; k < 90; k++) {
    const c = document.createElement('i');
    c.className = 'confeti';
    c.style.left = `${Math.random() * 100}vw`;
    c.style.background = colores[k % colores.length];
    c.style.animationDuration = `${2.2 + Math.random() * 2}s`;
    c.style.animationDelay = `${Math.random() * .6}s`;
    document.body.appendChild(c);
    setTimeout(() => c.remove(), 5000);
  }
}

iniciar();
