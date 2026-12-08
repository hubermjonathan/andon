create table team_settings (
  team text not null references teams,
  plugin text not null,
  data jsonb not null,
  primary key (team, plugin)
);

create table person_settings (
  login text not null references users,
  plugin text not null,
  data jsonb not null,
  primary key (login, plugin)
);
