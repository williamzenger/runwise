-- Store completed proofs separately from editable day snapshots.
create table runwise.delivery_proofs (
  org uuid not null references runwise.organisations(id),
  day text not null,
  connote text not null,
  evidence jsonb not null,
  primary key(org, day, connote)
);
alter table runwise.delivery_proofs enable row level security;
revoke all on runwise.delivery_proofs from public;
create policy tenant_scope on runwise.delivery_proofs to runwise_api
 using(org=runwise.active_org()) with check(org=runwise.active_org());
grant select,insert on runwise.delivery_proofs to runwise_api;
