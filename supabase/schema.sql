-- Mis Estudios: tablas, seguridad (RLS) y almacén de fotos
-- Todo lleva el prefijo estudio_ para no mezclarse con otras apps del mismo proyecto.
-- Cada usuario solo ve y toca sus propios datos.

create table if not exists public.estudio_asignaturas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  nombre text not null check (char_length(nombre) between 1 and 60),
  emoji text not null default '📘',
  color text not null default '#4f6bed',
  examen date,
  created_at timestamptz not null default now()
);

create table if not exists public.estudio_temas (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  asignatura_id uuid not null references public.estudio_asignaturas(id) on delete cascade,
  nombre text not null check (char_length(nombre) between 1 and 80),
  orden int not null default 0,
  created_at timestamptz not null default now()
);

-- Fotos de apuntes (tipo 'apunte') y de ejercicios ('ejercicio' / 'solucion')
create table if not exists public.estudio_fotos (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  asignatura_id uuid not null references public.estudio_asignaturas(id) on delete cascade,
  tema_id uuid references public.estudio_temas(id) on delete cascade,
  path text not null,
  texto text not null default '',
  estado text not null default 'pendiente' check (estado in ('pendiente','ok','error')),
  orden int not null default 0,
  created_at timestamptz not null default now()
);

-- Historial de resúmenes, explicaciones y ejercicios (también alimenta el test del día)
create table if not exists public.estudio_explicaciones (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  asignatura_id uuid not null references public.estudio_asignaturas(id) on delete cascade,
  tema_id uuid references public.estudio_temas(id) on delete set null,
  tipo text not null check (tipo in ('resumen','resumen_parte','explicacion','ejercicio','correccion','duda')),
  pregunta text not null default '',
  respuesta text not null default '',
  fotos text[] not null default '{}',
  created_at timestamptz not null default now()
);

-- Plan de estudio hasta el examen
create table if not exists public.estudio_plan (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  asignatura_id uuid not null references public.estudio_asignaturas(id) on delete cascade,
  tema_id uuid references public.estudio_temas(id) on delete set null,
  fecha date not null,
  tipo text not null default 'estudiar' check (tipo in ('estudiar','repasar','ejercicios','simulacro','examen')),
  texto text not null default '',
  hecho boolean not null default false,
  hecho_at timestamptz
);

-- Tests (test del día y simulacros)
create table if not exists public.estudio_tests (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references auth.users(id) on delete cascade default auth.uid(),
  fecha date not null default current_date,
  tipo text not null default 'diario' check (tipo in ('diario','simulacro','tema')),
  asignatura_id uuid references public.estudio_asignaturas(id) on delete cascade,
  titulo text not null default '',
  preguntas jsonb not null default '[]',
  respuestas jsonb,
  aciertos int,
  total int,
  created_at timestamptz not null default now()
);

create index if not exists estudio_asig_user on public.estudio_asignaturas(user_id);
create index if not exists estudio_temas_asig on public.estudio_temas(asignatura_id);
create index if not exists estudio_temas_user on public.estudio_temas(user_id);
create index if not exists estudio_fotos_tema on public.estudio_fotos(tema_id);
create index if not exists estudio_fotos_asig on public.estudio_fotos(asignatura_id);
create index if not exists estudio_fotos_user on public.estudio_fotos(user_id);
create index if not exists estudio_expl_user on public.estudio_explicaciones(user_id, created_at);
create index if not exists estudio_expl_asig on public.estudio_explicaciones(asignatura_id);
create index if not exists estudio_expl_tema on public.estudio_explicaciones(tema_id);
create index if not exists estudio_plan_user on public.estudio_plan(user_id, fecha);
create index if not exists estudio_plan_asig on public.estudio_plan(asignatura_id);
create index if not exists estudio_plan_tema on public.estudio_plan(tema_id);
create index if not exists estudio_tests_user on public.estudio_tests(user_id, fecha);
create index if not exists estudio_tests_asig on public.estudio_tests(asignatura_id);

do $$
declare t text;
begin
  foreach t in array array['estudio_asignaturas','estudio_temas','estudio_fotos','estudio_explicaciones','estudio_plan','estudio_tests'] loop
    execute format('alter table public.%I enable row level security', t);
    execute format('drop policy if exists "propio" on public.%I', t);
    execute format('create policy "propio" on public.%I for all to authenticated using ((select auth.uid()) = user_id) with check ((select auth.uid()) = user_id)', t);
  end loop;
end $$;

-- Almacén privado de fotos: cada usuario en su carpeta <user_id>/...
insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('estudio-fotos', 'estudio-fotos', false, 5242880, array['image/jpeg','image/png','image/webp'])
on conflict (id) do nothing;

drop policy if exists "estudio fotos propias" on storage.objects;
create policy "estudio fotos propias" on storage.objects for all to authenticated
  using (bucket_id = 'estudio-fotos' and (storage.foldername(name))[1] = (select auth.uid())::text)
  with check (bucket_id = 'estudio-fotos' and (storage.foldername(name))[1] = (select auth.uid())::text);

grant select, insert, update, delete on public.estudio_asignaturas, public.estudio_temas, public.estudio_fotos, public.estudio_explicaciones, public.estudio_plan, public.estudio_tests to authenticated;

-- Documentos (PDF, Word, PowerPoint, texto) junto a las fotos de apuntes
alter table public.estudio_fotos add column if not exists tipo text not null default 'foto' check (tipo in ('foto','documento'));
alter table public.estudio_fotos add column if not exists nombre text not null default '';
update storage.buckets set file_size_limit = 26214400, allowed_mime_types = null where id = 'estudio-fotos';

-- Resúmenes guardados (clave = qué temas resume) y versiones sencillas (origen_id = el texto normal)
alter table public.estudio_explicaciones add column if not exists clave text;
alter table public.estudio_explicaciones add column if not exists origen_id uuid references public.estudio_explicaciones(id) on delete cascade;
create index if not exists estudio_expl_origen on public.estudio_explicaciones(origen_id);
create index if not exists estudio_expl_clave on public.estudio_explicaciones(user_id, clave);

-- Apuntes condensados por tema (para temas muy largos y la IA gratuita, que admite poco texto por petición)
alter table public.estudio_temas add column if not exists condensado text not null default '';
alter table public.estudio_temas add column if not exists condensado_firma text not null default '';
