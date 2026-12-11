-- Partidas con admin: cualquiera crea una, muestra SU QR, los demás lo escanean.

create table public.partidas (
  codigo     text primary key,
  admin      uuid not null default auth.uid() references auth.users on delete cascade,
  mensajes   bigint[] not null,
  empieza    timestamptz,
  creado     timestamptz not null default now()
);

create table public.partida_jugadores (
  codigo   text not null references public.partidas(codigo) on delete cascade,
  jugador  uuid not null default auth.uid() references auth.users on delete cascade,
  alias    text not null check (char_length(alias) between 2 and 20),
  creado   timestamptz not null default now(),
  primary key (codigo, jugador)
);

create table public.partida_respuestas (
  codigo      text not null references public.partidas(codigo) on delete cascade,
  jugador     uuid not null default auth.uid(),
  mensaje_id  bigint not null references public.mensajes(id),
  dice_estafa boolean not null,
  acierto     boolean not null default false,
  ms          int not null check (ms >= 0),
  creado      timestamptz not null default now(),
  primary key (codigo, jugador, mensaje_id)
);

alter table public.partidas enable row level security;
alter table public.partida_jugadores enable row level security;
alter table public.partida_respuestas enable row level security;

create policy "leer partidas" on public.partidas for select to authenticated using (true);
create policy "leer jugadores partida" on public.partida_jugadores for select to authenticated using (true);
create policy "leer respuestas partida" on public.partida_respuestas for select to authenticated using (true);
create policy "responder en mi partida" on public.partida_respuestas for insert to authenticated
  with check (jugador = auth.uid() and exists (
    select 1 from public.partidas p join public.partida_jugadores j on j.codigo = p.codigo and j.jugador = auth.uid()
    where p.codigo = partida_respuestas.codigo and p.empieza is not null and p.empieza <= now() + interval '1 second'
      and partida_respuestas.mensaje_id = any (p.mensajes)));

create trigger partida_acierto before insert on public.partida_respuestas
  for each row execute function public.calcular_acierto();

-- Crea la partida (el admin también juega) con 5 estafas + 3 reales al azar.
create or replace function public.crear_partida(alias text)
returns text language plpgsql security definer set search_path = public as $$
declare v_codigo text; v_ids bigint[];
begin
  if auth.uid() is null then raise exception 'Necesitas entrar'; end if;
  loop
    v_codigo := upper(substr(translate(md5(random()::text), '0123456789', 'GHJKMNPRST'), 1, 4));
    exit when not exists (select 1 from partidas where codigo = v_codigo);
  end loop;
  select array_agg(id order by random()) into v_ids from (
    (select id from mensajes where origen = 'sistema' and es_estafa order by random() limit 5)
    union all
    (select id from mensajes where origen = 'sistema' and not es_estafa order by random() limit 3)
  ) s;
  insert into partidas (codigo, mensajes) values (v_codigo, v_ids);
  insert into partida_jugadores (codigo, alias) values (v_codigo, left(trim(alias), 20));
  return v_codigo;
end $$;

create or replace function public.unirse_partida(codigo text, alias text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from partidas p where p.codigo = upper(unirse_partida.codigo)) then
    raise exception 'No existe una partida con ese código';
  end if;
  insert into partida_jugadores (codigo, jugador, alias)
  values (upper(unirse_partida.codigo), auth.uid(), left(trim(unirse_partida.alias), 20))
  on conflict on constraint partida_jugadores_pkey do update set alias = excluded.alias;
end $$;

create or replace function public.empezar_partida(codigo text)
returns void language plpgsql security definer set search_path = public as $$
begin
  update partidas set empieza = now() + interval '4 seconds'
  where partidas.codigo = upper(empezar_partida.codigo) and admin = auth.uid() and empieza is null;
  if not found then raise exception 'Solo el admin puede empezar la partida'; end if;
end $$;

grant execute on function public.crear_partida(text), public.unirse_partida(text, text), public.empezar_partida(text) to authenticated;
revoke execute on function public.crear_partida(text), public.unirse_partida(text, text), public.empezar_partida(text) from anon, public;

alter publication supabase_realtime add table public.partidas, public.partida_jugadores, public.partida_respuestas;
