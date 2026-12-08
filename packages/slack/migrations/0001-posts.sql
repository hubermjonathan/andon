create table slack_posts (
  deposit bigint primary key,
  team text not null,
  channel text not null,
  ts text not null
);
