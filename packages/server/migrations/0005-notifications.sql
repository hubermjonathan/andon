alter table teams add column reviewers text[] not null default '{}';
alter table teams add column time_zone text not null default 'UTC';
alter table teams add column quiet_start text not null default '19:00';
alter table teams add column quiet_end text not null default '08:00';
alter table teams add column notify smallint[] not null default '{0,1,2}';
alter table teams add column skip_quiet_hours smallint[] not null default '{0}';
alter table categories add column reviewers text[] not null default '{}';
