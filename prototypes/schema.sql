-- The minimal tables the prototypes write to (see the queries in ts/server.ts and go/main.go). Load it once:
-- psql -h 127.0.0.1 -p 55432 -U postgres -d pockit -f schema.sql
create table if not exists gadgets (
  id text primary key,
  board text not null,
  online boolean not null default false,
  last_seen timestamptz not null default now()
);

create table if not exists utterances (
  id bigserial primary key,
  gadget_id text not null,
  bytes integer not null,
  created_at timestamptz not null default now()
);

create table if not exists notices (
  id bigserial primary key,
  gadget_id text not null,
  text text not null,
  created_at timestamptz not null default now()
);
