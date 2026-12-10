-- Duelo 1 vs 1: uno crea la sala y muestra su QR, el otro lo escanea.

create table public.duelos (
  codigo        text primary key,
  creador       uuid not null default auth.uid() references auth.users on delete cascade,
  alias_creador text not null check (char_length(alias_creador) between 2 and 20),
  rival         uuid references auth.users on delete cascade,
  alias_rival   text check (char_length(alias_rival) between 2 and 20),
  mensajes      bigint[] not null,
  empieza       timestamptz,
  creado        timestamptz not null default now()
);

create table public.duelo_respuestas (
  codigo      text not null references public.duelos(codigo) on delete cascade,
  jugador     uuid not null default auth.uid(),
  mensaje_id  bigint not null references public.mensajes(id),
  dice_estafa boolean not null,
  acierto     boolean not null default false,
  ms          int not null check (ms >= 0),
  creado      timestamptz not null default now(),
  primary key (codigo, jugador, mensaje_id)
);

alter table public.duelos enable row level security;
alter table public.duelo_respuestas enable row level security;

create policy "leer duelos" on public.duelos for select to authenticated using (true);
create policy "leer respuestas" on public.duelo_respuestas for select to authenticated using (true);
create policy "responder en mi duelo" on public.duelo_respuestas for insert to authenticated
  with check (jugador = auth.uid() and exists (
    select 1 from public.duelos d where d.codigo = duelo_respuestas.codigo
      and d.empieza is not null and auth.uid() in (d.creador, d.rival)
      and duelo_respuestas.mensaje_id = any (d.mensajes)));

-- El acierto lo calcula la base de datos, no el celular.
create or replace function public.calcular_acierto() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.acierto := (select m.es_estafa = new.dice_estafa from mensajes m where m.id = new.mensaje_id);
  return new;
end $$;
create trigger duelo_acierto before insert on public.duelo_respuestas
  for each row execute function public.calcular_acierto();

-- 4 estafas + 3 reales al azar, de los mensajes de sistema.
create or replace function public.crear_duelo(alias text)
returns text language plpgsql security definer set search_path = public as $$
declare v_codigo text; v_ids bigint[];
begin
  if auth.uid() is null then raise exception 'Necesitas entrar'; end if;
  loop
    v_codigo := upper(substr(translate(md5(random()::text), '0123456789', 'GHJKMNPRST'), 1, 4));
    exit when char_length(v_codigo) = 4 and not exists (select 1 from duelos where codigo = v_codigo);
  end loop;
  select array_agg(id order by random()) into v_ids from (
    (select id from mensajes where origen = 'sistema' and es_estafa order by random() limit 4)
    union all
    (select id from mensajes where origen = 'sistema' and not es_estafa order by random() limit 3)
  ) s;
  insert into duelos (codigo, alias_creador, mensajes) values (v_codigo, left(trim(alias), 20), v_ids);
  return v_codigo;
end $$;

create or replace function public.unirse_duelo(codigo text, alias text)
returns void language plpgsql security definer set search_path = public as $$
declare d duelos;
begin
  select * into d from duelos where duelos.codigo = upper(unirse_duelo.codigo);
  if d is null then raise exception 'No existe esa sala'; end if;
  if d.creador = auth.uid() then raise exception 'Es tu propia sala: compártela con otra persona'; end if;
  if d.rival is not null and d.rival <> auth.uid() then raise exception 'La sala ya está llena'; end if;
  update duelos set rival = auth.uid(), alias_rival = left(trim(unirse_duelo.alias), 20),
    empieza = coalesce(empieza, now() + interval '4 seconds')
  where duelos.codigo = d.codigo;
end $$;

grant execute on function public.crear_duelo(text), public.unirse_duelo(text, text) to authenticated;
revoke execute on function public.crear_duelo(text), public.unirse_duelo(text, text) from anon, public;

alter publication supabase_realtime add table public.duelos, public.duelo_respuestas;
