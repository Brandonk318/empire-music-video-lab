create table if not exists studio_projects (
  id text primary key,
  user_id text not null,
  name text not null,
  payload text not null,
  updated_at timestamptz not null default now()
);

create index if not exists studio_projects_user_idx on studio_projects (user_id, updated_at desc);
