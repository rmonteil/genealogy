-- =====================================================================
-- Généalogie — schéma initial
-- Arbres partagés entre membres d'une famille, personnes, liens de
-- parenté, unions et documents (photos, actes, textes...).
-- Toutes les tables sont protégées par RLS : on ne voit que les arbres
-- dont on est membre.
-- =====================================================================


-- ---------------------------------------------------------------------
-- Arbres et membres
-- ---------------------------------------------------------------------
create table public.trees (
  id          uuid primary key default gen_random_uuid(),
  name        text not null check (length(trim(name)) > 0),
  created_by  uuid not null default auth.uid() references auth.users (id) on delete cascade,
  root_person_id uuid,
  created_at  timestamptz not null default now()
);

create table public.tree_members (
  tree_id    uuid not null references public.trees (id) on delete cascade,
  user_id    uuid not null references auth.users (id) on delete cascade,
  role       text not null check (role in ('owner', 'editor', 'viewer')),
  email      text,
  created_at timestamptz not null default now(),
  primary key (tree_id, user_id)
);
create index tree_members_user_idx on public.tree_members (user_id);

create table public.tree_invitations (
  id         uuid primary key default gen_random_uuid(),
  tree_id    uuid not null references public.trees (id) on delete cascade,
  email      text not null check (email = lower(trim(email))),
  role       text not null check (role in ('editor', 'viewer')),
  invited_by uuid not null default auth.uid() references auth.users (id) on delete cascade,
  created_at timestamptz not null default now(),
  unique (tree_id, email)
);
create index tree_invitations_email_idx on public.tree_invitations (email);

-- Fonctions d'aide aux politiques (security definer pour éviter la
-- récursion des politiques sur tree_members).
create or replace function public.tree_role(p_tree_id uuid)
returns text
language sql stable security definer set search_path = public
as $$
  select role from public.tree_members
  where tree_id = p_tree_id and user_id = auth.uid();
$$;

create or replace function public.can_read_tree(p_tree_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select public.tree_role(p_tree_id) is not null;
$$;

create or replace function public.can_edit_tree(p_tree_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(public.tree_role(p_tree_id) in ('owner', 'editor'), false);
$$;

create or replace function public.is_tree_owner(p_tree_id uuid)
returns boolean
language sql stable security definer set search_path = public
as $$
  select coalesce(public.tree_role(p_tree_id) = 'owner', false);
$$;

-- Variante texte pour les politiques du stockage (1er dossier = id de l'arbre).
create or replace function public.tree_id_from_text(p text)
returns uuid
language sql immutable
as $$
  select case
    when p ~* '^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$' then p::uuid
    else null
  end;
$$;

-- ---------------------------------------------------------------------
-- Personnes
-- Les dates sont du texte libre (« vers 1850 », « 12/03/1921 », « 1921 »)
-- car la généalogie est souvent approximative. L'année est extraite
-- côté application pour le tri.
-- ---------------------------------------------------------------------
create table public.persons (
  id           uuid primary key default gen_random_uuid(),
  tree_id      uuid not null references public.trees (id) on delete cascade,
  first_names  text not null default '',
  last_name    text not null default '',
  birth_name   text not null default '',
  sex          text not null default 'U' check (sex in ('F', 'M', 'U')),
  birth_date   text not null default '',
  birth_place  text not null default '',
  death_date   text not null default '',
  death_place  text not null default '',
  is_deceased  boolean not null default false,
  occupation   text not null default '',
  notes        text not null default '',
  photo_document_id uuid,
  created_at   timestamptz not null default now(),
  updated_at   timestamptz not null default now(),
  unique (tree_id, id)
);
create index persons_tree_idx on public.persons (tree_id);

alter table public.trees
  add constraint trees_root_person_fk
  foreign key (root_person_id) references public.persons (id) on delete set null;

-- Lien parent → enfant
create table public.parent_links (
  tree_id    uuid not null,
  parent_id  uuid not null,
  child_id   uuid not null,
  created_at timestamptz not null default now(),
  primary key (parent_id, child_id),
  check (parent_id <> child_id),
  foreign key (tree_id, parent_id) references public.persons (tree_id, id) on delete cascade,
  foreign key (tree_id, child_id)  references public.persons (tree_id, id) on delete cascade
);
create index parent_links_tree_idx  on public.parent_links (tree_id);
create index parent_links_child_idx on public.parent_links (child_id);

-- Unions (mariage, PACS, union libre)
create table public.unions (
  id          uuid primary key default gen_random_uuid(),
  tree_id     uuid not null,
  person1_id  uuid not null,
  person2_id  uuid not null,
  kind        text not null default 'mariage' check (kind in ('mariage', 'pacs', 'union', 'autre')),
  date        text not null default '',
  place       text not null default '',
  ended       boolean not null default false,
  created_at  timestamptz not null default now(),
  check (person1_id <> person2_id),
  foreign key (tree_id, person1_id) references public.persons (tree_id, id) on delete cascade,
  foreign key (tree_id, person2_id) references public.persons (tree_id, id) on delete cascade
);
create index unions_tree_idx on public.unions (tree_id);

-- ---------------------------------------------------------------------
-- Documents (fichiers dans le bucket « documents », chemin <tree_id>/<uuid>.<ext>)
-- ---------------------------------------------------------------------
create table public.documents (
  id           uuid primary key default gen_random_uuid(),
  tree_id      uuid not null references public.trees (id) on delete cascade,
  title        text not null default '',
  kind         text not null default 'autre' check (kind in ('photo', 'acte', 'texte', 'autre')),
  description  text not null default '',
  doc_date     text not null default '',
  storage_path text not null unique,
  mime_type    text not null default '',
  size_bytes   bigint not null default 0,
  uploaded_by  uuid default auth.uid() references auth.users (id) on delete set null,
  created_at   timestamptz not null default now(),
  unique (tree_id, id)
);
create index documents_tree_idx on public.documents (tree_id);

alter table public.persons
  add constraint persons_photo_fk
  foreign key (photo_document_id) references public.documents (id) on delete set null;

create table public.document_persons (
  tree_id     uuid not null,
  document_id uuid not null,
  person_id   uuid not null,
  primary key (document_id, person_id),
  foreign key (tree_id, document_id) references public.documents (tree_id, id) on delete cascade,
  foreign key (tree_id, person_id)   references public.persons (tree_id, id) on delete cascade
);
create index document_persons_person_idx on public.document_persons (person_id);

-- updated_at automatique
create or replace function public.touch_updated_at()
returns trigger language plpgsql as $$
begin
  new.updated_at = now();
  return new;
end;
$$;
create trigger persons_touch before update on public.persons
  for each row execute function public.touch_updated_at();

-- ---------------------------------------------------------------------
-- RPC
-- ---------------------------------------------------------------------

-- Crée un arbre et en fait le propriétaire l'utilisateur courant.
create or replace function public.create_tree(p_name text)
returns public.trees
language plpgsql security definer set search_path = public
as $$
declare
  t public.trees;
begin
  if auth.uid() is null then
    raise exception 'Non connecté';
  end if;
  insert into public.trees (name, created_by) values (trim(p_name), auth.uid()) returning * into t;
  insert into public.tree_members (tree_id, user_id, role, email)
    values (t.id, auth.uid(), 'owner', lower(auth.jwt() ->> 'email'));
  return t;
end;
$$;

-- Rejoint les arbres auxquels l'adresse e-mail de l'utilisateur a été invitée.
create or replace function public.accept_my_invitations()
returns integer
language plpgsql security definer set search_path = public
as $$
declare
  v_email text := lower(auth.jwt() ->> 'email');
  n integer := 0;
begin
  if auth.uid() is null or v_email is null then
    return 0;
  end if;
  insert into public.tree_members (tree_id, user_id, role, email)
    select i.tree_id, auth.uid(), i.role, v_email
    from public.tree_invitations i
    where i.email = v_email
  on conflict (tree_id, user_id) do nothing;
  get diagnostics n = row_count;
  delete from public.tree_invitations where email = v_email;
  return n;
end;
$$;

revoke execute on function public.create_tree(text) from anon;
revoke execute on function public.accept_my_invitations() from anon;

-- ---------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------
alter table public.trees            enable row level security;
alter table public.tree_members     enable row level security;
alter table public.tree_invitations enable row level security;
alter table public.persons          enable row level security;
alter table public.parent_links     enable row level security;
alter table public.unions           enable row level security;
alter table public.documents        enable row level security;
alter table public.document_persons enable row level security;

-- trees (création via create_tree)
create policy trees_select on public.trees for select to authenticated
  using (public.can_read_tree(id));
create policy trees_update on public.trees for update to authenticated
  using (public.can_edit_tree(id)) with check (public.can_edit_tree(id));
create policy trees_delete on public.trees for delete to authenticated
  using (public.is_tree_owner(id));

-- tree_members
create policy members_select on public.tree_members for select to authenticated
  using (public.can_read_tree(tree_id));
create policy members_update on public.tree_members for update to authenticated
  using (public.is_tree_owner(tree_id) and user_id <> auth.uid())
  with check (public.is_tree_owner(tree_id) and role <> 'owner');
create policy members_delete on public.tree_members for delete to authenticated
  using ((public.is_tree_owner(tree_id) and user_id <> auth.uid())
         or (user_id = auth.uid() and role <> 'owner'));

-- tree_invitations
create policy invitations_select on public.tree_invitations for select to authenticated
  using (public.is_tree_owner(tree_id));
create policy invitations_insert on public.tree_invitations for insert to authenticated
  with check (public.is_tree_owner(tree_id));
create policy invitations_delete on public.tree_invitations for delete to authenticated
  using (public.is_tree_owner(tree_id));

-- Tables de contenu : lecture pour les membres, écriture pour owner/editor.
do $$
declare
  t text;
begin
  foreach t in array array['persons', 'parent_links', 'unions', 'documents', 'document_persons'] loop
    execute format('create policy %1$s_select on public.%1$s for select to authenticated using (public.can_read_tree(tree_id))', t);
    execute format('create policy %1$s_insert on public.%1$s for insert to authenticated with check (public.can_edit_tree(tree_id))', t);
    execute format('create policy %1$s_update on public.%1$s for update to authenticated using (public.can_edit_tree(tree_id)) with check (public.can_edit_tree(tree_id))', t);
    execute format('create policy %1$s_delete on public.%1$s for delete to authenticated using (public.can_edit_tree(tree_id))', t);
  end loop;
end;
$$;

-- ---------------------------------------------------------------------
-- Stockage : bucket privé « documents »
-- ---------------------------------------------------------------------
insert into storage.buckets (id, name, public, file_size_limit)
values ('documents', 'documents', false, 52428800) -- 50 Mo
on conflict (id) do nothing;

create policy documents_objects_select on storage.objects for select to authenticated
  using (bucket_id = 'documents'
         and public.can_read_tree(public.tree_id_from_text((storage.foldername(name))[1])));
create policy documents_objects_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'documents'
              and public.can_edit_tree(public.tree_id_from_text((storage.foldername(name))[1])));
create policy documents_objects_update on storage.objects for update to authenticated
  using (bucket_id = 'documents'
         and public.can_edit_tree(public.tree_id_from_text((storage.foldername(name))[1])));
create policy documents_objects_delete on storage.objects for delete to authenticated
  using (bucket_id = 'documents'
         and public.can_edit_tree(public.tree_id_from_text((storage.foldername(name))[1])));
