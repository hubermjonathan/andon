create table users (
  login text primary key,
  created_at timestamptz not null default now()
);

create table sessions (
  token_hash text primary key,
  login text not null references users,
  created_at timestamptz not null default now()
);

create table teams (
  name text primary key,
  created_at timestamptz not null default now()
);

create table memberships (
  team text not null references teams,
  login text not null references users,
  primary key (team, login)
);

create table categories (
  team text not null references teams,
  name text not null,
  primary key (team, name)
);

create table deposits (
  id bigint generated always as identity primary key,
  url text not null,
  repo text not null,
  number integer not null,
  person text references users,
  team text references teams,
  depositor text not null references users,
  note text,
  priority smallint check (priority between 0 and 3),
  category text,
  deposited_at timestamptz not null default now(),
  check (person is not null or team is not null),
  foreign key (team, category) references categories (team, name)
);

create unique index deposits_once_per_team on deposits (url, team) where person is null;
create unique index deposits_once_per_person on deposits (url, person) where person is not null;
