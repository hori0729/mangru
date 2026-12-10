-- Mangru 망루 · Phishing Royale
-- Núcleo: Search embeddings con pgvector (gte-small, 384 dimensiones)

create extension if not exists vector with schema extensions;

-- ───────────── Tablas ─────────────

create table public.jugadores (
  id      uuid primary key default auth.uid() references auth.users on delete cascade,
  alias   text not null check (char_length(alias) between 2 and 20),
  creado  timestamptz not null default now()
);

create table public.mensajes (
  id         bigserial primary key,
  texto      text not null check (char_length(texto) <= 280),
  remitente  text not null default 'Desconocido' check (char_length(remitente) <= 40),
  es_estafa  boolean not null,
  origen     text not null check (origen in ('sistema','jugador')),
  ronda      int not null default 0,          -- 0 = patrón oculto del detector
  canal      text not null default 'sms' check (canal in ('sms','whatsapp','correo')),
  autor      uuid references public.jugadores(id) on delete cascade,
  embedding  extensions.vector(384),
  similitud  real,                             -- resultado del detector
  patron     text,                             -- sistema: nombre del patrón; jugador: patrón más parecido
  cazado     boolean not null default false,
  revelado   boolean not null default false,
  creado     timestamptz not null default now()
);

create index mensajes_embedding_idx on public.mensajes
  using hnsw (embedding extensions.vector_cosine_ops);

create table public.votos (
  jugador      uuid not null default auth.uid() references public.jugadores(id) on delete cascade,
  mensaje_id   bigint not null references public.mensajes(id) on delete cascade,
  dice_estafa  boolean not null,
  creado       timestamptz not null default now(),
  primary key (jugador, mensaje_id)
);

create table public.juego (
  id          int primary key check (id = 1),
  fase        text not null check (fase in ('lobby','votar','revelar','escribir','final')),
  ronda       int not null default 1,
  mensaje_id  bigint references public.mensajes(id) on delete set null,
  termina     timestamptz,
  umbral      real not null default 0.90,
  actualizado timestamptz not null default now()
);
insert into public.juego (id, fase, ronda, mensaje_id, termina) values (1, 'lobby', 1, null, null);

create table public.secreto (clave text not null);

-- ───────────── RLS ─────────────

alter table public.jugadores enable row level security;
alter table public.mensajes  enable row level security;
alter table public.votos     enable row level security;
alter table public.juego     enable row level security;
alter table public.secreto   enable row level security;
revoke all on public.secreto from anon, authenticated;

create policy "leer jugadores" on public.jugadores for select to authenticated using (true);
create policy "crear mi jugador" on public.jugadores for insert to authenticated with check (id = auth.uid());
create policy "editar mi jugador" on public.jugadores for update to authenticated using (id = auth.uid()) with check (id = auth.uid());

create policy "leer mensajes" on public.mensajes for select to authenticated using (true);
create policy "leer juego" on public.juego for select to authenticated using (true);
create policy "leer votos" on public.votos for select to authenticated using (true);

-- Solo se vota el mensaje en pantalla, mientras corre el reloj, y nunca el propio.
create or replace function public.puede_votar(p_mensaje bigint)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (
    select 1 from juego j
    where j.id = 1 and j.fase = 'votar' and j.mensaje_id = p_mensaje
      and (j.termina is null or now() <= j.termina + interval '2 seconds')
  ) and not exists (
    select 1 from mensajes m where m.id = p_mensaje and m.autor = auth.uid()
  );
$$;

create policy "votar" on public.votos for insert to authenticated
  with check (jugador = auth.uid() and public.puede_votar(mensaje_id));
create policy "cambiar voto" on public.votos for update to authenticated
  using (jugador = auth.uid()) with check (jugador = auth.uid() and public.puede_votar(mensaje_id));

-- ───────────── RPC: detector (Search embeddings) ─────────────

-- Patrón de estafa conocido más parecido, por similitud coseno.
create or replace function public.cazar(emb extensions.vector(384))
returns table (mensaje_id bigint, patron text, similitud real)
language sql stable security definer set search_path = public, extensions as $$
  select m.id, coalesce(m.patron, m.remitente), (1 - (m.embedding <=> emb))::real
  from mensajes m
  where m.origen = 'sistema' and m.es_estafa and m.embedding is not null
  order by m.embedding <=> emb
  limit 1;
$$;

create or replace function public.enviar_estafa(texto text, remitente text, emb extensions.vector(384))
returns jsonb
language plpgsql security definer set search_path = public, extensions as $$
declare
  v_fase   text;
  v_umbral real;
  v_id     bigint;
  v_patron text;
  v_sim    real;
  v_cazado boolean;
begin
  if auth.uid() is null then raise exception 'Necesitas entrar al juego'; end if;
  if not exists (select 1 from jugadores where id = auth.uid()) then raise exception 'Primero elige tu alias'; end if;
  select j.fase, j.umbral into v_fase, v_umbral from juego j where j.id = 1;
  if v_fase <> 'escribir' then raise exception 'La escritura está cerrada'; end if;
  if char_length(trim(texto)) < 10 then raise exception 'Escribe al menos 10 caracteres'; end if;
  if exists (select 1 from mensajes m where m.autor = auth.uid() and m.ronda = 2 and not m.cazado) then
    raise exception 'Ya tienes una estafa en juego';
  end if;

  select c.patron, c.similitud into v_patron, v_sim from cazar(emb) c;
  v_cazado := coalesce(v_sim, 0) >= v_umbral;

  insert into mensajes (texto, remitente, es_estafa, origen, ronda, canal, autor, embedding, similitud, patron, cazado)
  values (left(trim(texto), 280),
          left(coalesce(nullif(trim(remitente), ''), 'Desconocido'), 40),
          true, 'jugador', 2, 'sms', auth.uid(), emb, v_sim, v_patron, v_cazado)
  returning id into v_id;

  return jsonb_build_object('id', v_id, 'similitud', v_sim, 'patron', v_patron, 'cazado', v_cazado, 'umbral', v_umbral);
end $$;

-- ───────────── RPC: anfitrión ─────────────

create or replace function public.es_anfitrion(p_clave text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from secreto s where s.clave = p_clave);
$$;

-- Fija la clave del anfitrión solo si todavía no existe.
create or replace function public.inicializar_clave(p_clave text)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  if exists (select 1 from secreto) then return false; end if;
  if char_length(p_clave) < 12 then raise exception 'Clave muy corta'; end if;
  insert into secreto (clave) values (p_clave);
  return true;
end $$;

create or replace function public.host(clave text, fase text, ronda int default null, mensaje_id bigint default null, segundos int default null)
returns void
language plpgsql security definer set search_path = public as $$
begin
  if not public.es_anfitrion(host.clave) then raise exception 'Clave de anfitrión incorrecta'; end if;
  update juego set
    fase        = host.fase,
    ronda       = coalesce(host.ronda, juego.ronda),
    mensaje_id  = host.mensaje_id,
    termina     = case when host.segundos is null then null else now() + make_interval(secs => host.segundos) end,
    actualizado = now()
  where juego.id = 1;
  if host.fase = 'revelar' and host.mensaje_id is not null then
    update mensajes set revelado = true where mensajes.id = host.mensaje_id;
  end if;
end $$;

create or replace function public.ajustar_umbral(clave text, umbral real)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.es_anfitrion(ajustar_umbral.clave) then raise exception 'Clave de anfitrión incorrecta'; end if;
  update juego set umbral = ajustar_umbral.umbral, actualizado = now() where id = 1;
end $$;

create or replace function public.guardar_embedding(clave text, id bigint, emb extensions.vector(384))
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  if not public.es_anfitrion(guardar_embedding.clave) then raise exception 'Clave de anfitrión incorrecta'; end if;
  update mensajes set embedding = guardar_embedding.emb
  where mensajes.id = guardar_embedding.id and mensajes.origen = 'sistema';
end $$;

-- Vuelve todo a cero (borra votos y estafas de jugadores).
create or replace function public.reiniciar(clave text, borrar_jugadores boolean default false)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.es_anfitrion(reiniciar.clave) then raise exception 'Clave de anfitrión incorrecta'; end if;
  delete from votos where true;
  delete from mensajes where origen = 'jugador';
  update mensajes set revelado = false where revelado;
  if borrar_jugadores then delete from jugadores where true; end if;
  update juego set fase = 'lobby', ronda = 1, mensaje_id = null, termina = null, actualizado = now() where id = 1;
end $$;

-- ───────────── Vistas ─────────────

-- 100 por acierto en mensajes revelados; 150 al autor por cada voto "Real" en su estafa.
create or replace view public.ranking as
with aciertos as (
  select v.jugador, count(*) * 100 as pts
  from votos v join mensajes m on m.id = v.mensaje_id
  where m.revelado and v.dice_estafa = m.es_estafa
  group by v.jugador
), enganos as (
  select m.autor as jugador, count(*) * 150 as pts
  from votos v join mensajes m on m.id = v.mensaje_id
  where m.revelado and m.autor is not null and not v.dice_estafa and v.jugador <> m.autor
  group by m.autor
)
select j.id, j.alias,
       (coalesce(a.pts, 0) + coalesce(e.pts, 0))::int as puntos,
       coalesce(a.pts, 0)::int as puntos_acierto,
       coalesce(e.pts, 0)::int as puntos_engano
from jugadores j
left join aciertos a on a.jugador = j.id
left join enganos e on e.jugador = j.id
order by puntos desc, j.creado;

-- Estafas de jugadores ya mostradas, con cuántos cayeron.
create or replace view public.estafas_reveladas as
select m.id, m.texto, m.remitente, m.similitud, m.patron, j.alias,
       count(v.*) filter (where not v.dice_estafa)::int as cayeron,
       count(v.*)::int as votos
from mensajes m
join jugadores j on j.id = m.autor
left join votos v on v.mensaje_id = m.id
where m.origen = 'jugador' and m.revelado
group by m.id, j.alias
order by cayeron desc, m.similitud asc nulls last;

grant select on public.ranking, public.estafas_reveladas to authenticated;
revoke select on public.ranking, public.estafas_reveladas from anon;

-- ───────────── Permisos de funciones ─────────────
revoke execute on function public.cazar(extensions.vector), public.enviar_estafa(text, text, extensions.vector),
  public.host(text, text, int, bigint, int), public.guardar_embedding(text, bigint, extensions.vector),
  public.reiniciar(text, boolean), public.ajustar_umbral(text, real), public.inicializar_clave(text),
  public.es_anfitrion(text), public.puede_votar(bigint) from public, anon;
grant execute on function public.cazar(extensions.vector), public.enviar_estafa(text, text, extensions.vector),
  public.host(text, text, int, bigint, int), public.guardar_embedding(text, bigint, extensions.vector),
  public.reiniciar(text, boolean), public.ajustar_umbral(text, real), public.inicializar_clave(text),
  public.es_anfitrion(text), public.puede_votar(bigint) to authenticated;

-- ───────────── Realtime ─────────────
alter publication supabase_realtime add table public.juego, public.votos, public.mensajes, public.jugadores;

-- Reloj del servidor para sincronizar cuentas regresivas en los celulares.
create or replace function public.ahora() returns timestamptz language sql stable as $$ select now() $$;
grant execute on function public.ahora() to anon, authenticated;
