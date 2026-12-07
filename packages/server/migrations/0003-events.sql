create table events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  kind text not null,
  team text,
  person text,
  data jsonb not null
);
