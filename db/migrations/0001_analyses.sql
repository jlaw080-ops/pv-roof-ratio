create table analyses (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  address text not null,
  buildings jsonb not null,
  geo jsonb not null,
  state jsonb not null,
  result jsonb not null,
  image_path text not null
);
