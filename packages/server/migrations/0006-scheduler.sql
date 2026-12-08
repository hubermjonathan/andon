create table cursors (
  name text primary key,
  position bigint not null
);

insert into cursors (name, position) select 'notify', coalesce(max(id), 0) from events;

create table jobs (
  key text primary key,
  kind text not null,
  run_at timestamptz not null,
  data jsonb not null
);

create index jobs_by_time on jobs (run_at);
