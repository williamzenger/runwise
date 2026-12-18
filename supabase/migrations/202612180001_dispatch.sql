-- Apply once with the migration owner. Only the trusted API may enter the scoped role.
create schema runwise;
revoke all on schema runwise from public;
create role runwise_api nologin noinherit nobypassrls;
grant runwise_api to current_user;
grant usage on schema runwise to runwise_api;
set search_path=runwise,public;
create table organisations(id uuid primary key, name text not null, complete boolean not null default false);
create table memberships(org uuid references organisations, user_id uuid not null, role text not null check(role in ('owner','manager','dispatcher','viewer','driver')),primary key(org,user_id));
create table depots(org uuid primary key references organisations, config jsonb not null);
create table customers(org uuid references organisations, site text, details jsonb not null, primary key(org,site));
create table days(org uuid references organisations, day text check(day ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'), revision integer not null, metadata jsonb not null, primary key(org,day));
create table vehicles(org uuid,day text,id text,position int not null,details jsonb not null,primary key(org,day,id),foreign key(org,day) references days on delete cascade);
create table drivers(like vehicles including all);
alter table drivers add foreign key(org,day) references days on delete cascade;
create table trailers(like vehicles including all);
alter table trailers add foreign key(org,day) references days on delete cascade;
create table consignments(like vehicles including all);
alter table consignments add foreign key(org,day) references days on delete cascade;
create table freight_items(org uuid,day text,connote text,position int,details jsonb not null,primary key(org,day,connote,position),foreign key(org,day,connote) references consignments on delete cascade);
create table runs(org uuid,day text,id int,position int not null,vehicle text not null,details jsonb not null,primary key(org,day,id),foreign key(org,day,vehicle) references vehicles on delete cascade);
create table run_stops(org uuid,day text,run_id int,position int,connote text not null,primary key(org,day,run_id,position),unique(org,day,connote),foreign key(org,day,run_id) references runs on delete cascade,foreign key(org,day,connote) references consignments on delete cascade);
create table audit_logs(org uuid references organisations,day text,revision int,actor uuid,created_at timestamptz default now(),primary key(org,day,revision));
create table run_revisions(org uuid,day text,run_id int,revision int,details jsonb not null,primary key(org,day,run_id,revision),foreign key(org,day,revision) references audit_logs);
alter table memberships enable row level security;
alter table organisations enable row level security;
create function active_org() returns uuid language sql stable as $$ select nullif(current_setting('runwise.org',true),'')::uuid $$;
create policy organisation_scope on organisations to runwise_api using(id=active_org());
grant select,update(complete) on organisations to runwise_api;
do $$
declare t text;
begin
 for t in select tablename from pg_tables where schemaname='runwise' and tablename not in ('memberships','organisations')
 loop
 execute format('alter table runwise.%I enable row level security',t);
 execute format('create policy tenant_scope on runwise.%I to runwise_api using(org=runwise.active_org()) with check(org=runwise.active_org())',t);
 execute format('grant select,insert on runwise.%I to runwise_api',t);
 if t not in ('audit_logs','run_revisions') then execute format('grant update,delete on runwise.%I to runwise_api',t); end if;
 end loop;
end $$;
reset search_path;
