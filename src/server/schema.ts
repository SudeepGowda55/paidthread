// Applied on boot; every statement is idempotent.
export const SCHEMA = /* sql */ `
-- Paid Thread schema. Applied on boot (idempotent). Two areas:
--   public.*      the merchant backend (orders, payments, webhook log, outbox)
--   ziina_mock.*  the stand-in for Ziina's API; the backend only reaches it over HTTP

create table if not exists workspaces (
  id            uuid primary key,
  merchant_name text not null,
  created_at    timestamptz not null default now()
);

create table if not exists products (
  id           text not null,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  name         text not null,
  aliases      text[] not null default '{}',
  price_fils   integer not null check (price_fils > 0),
  active       boolean not null default true,
  primary key (workspace_id, id)
);

create table if not exists orders (
  id                 uuid primary key,
  workspace_id       uuid not null references workspaces(id) on delete cascade,
  ref                text not null,
  customer_name      text not null,
  items              jsonb not null,
  notes              text,
  delivery_fils      integer not null default 0,
  amount_fils        integer not null check (amount_fils >= 200),
  status             text not null default 'draft',
  link_state         text not null default 'none',
  link_started_at    timestamptz,
  payment_intent_id  text unique,
  payment_status     text,
  redirect_url       text,
  paid_via           text,
  paid_at            timestamptz,
  card_brand         text,
  card_last_four     text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);
create index if not exists orders_ws_idx on orders (workspace_id, created_at desc);
create index if not exists orders_awaiting_idx on orders (status, link_started_at) where status = 'awaiting_payment';

create table if not exists refunds (
  id                uuid primary key,
  order_id          uuid not null references orders(id) on delete cascade,
  payment_intent_id text not null,
  amount_fils       integer not null,
  status            text not null default 'requested',
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);
create unique index if not exists refunds_one_per_order on refunds (order_id);

create table if not exists messages (
  id           bigserial primary key,
  workspace_id uuid not null references workspaces(id) on delete cascade,
  author       text not null,
  body         text not null,
  order_id     uuid,
  meta         jsonb,
  created_at   timestamptz not null default now()
);
create index if not exists messages_ws_idx on messages (workspace_id, id);

-- Append-only log of every webhook request, accepted or not.
create table if not exists webhook_events (
  id          bigserial primary key,
  received_at timestamptz not null default now(),
  event       text,
  object_id   text,
  status      text,
  source_ip   text,
  ip_ok       boolean not null,
  sig_ok      boolean not null,
  body_sha256 text not null,
  outcome     text not null,
  workspace_id uuid,
  body        jsonb
);
create index if not exists webhook_events_ws_idx on webhook_events (workspace_id, id desc);
create index if not exists webhook_events_hash_idx on webhook_events (body_sha256);

create table if not exists reconcile_runs (
  id           bigserial primary key,
  started_at   timestamptz not null default now(),
  checked      integer not null,
  fixed        integer not null,
  details      jsonb not null default '[]'
);

-- Transactional outbox: every state change writes a row in the same transaction; the SSE stream tails it.
create table if not exists events (
  id           bigserial primary key,
  workspace_id uuid not null,
  type         text not null,
  payload      jsonb not null,
  created_at   timestamptz not null default now()
);
create index if not exists events_ws_idx on events (workspace_id, id);

create table if not exists rate_limits (
  key          text not null,
  window_start timestamptz not null,
  count        integer not null,
  primary key (key, window_start)
);

create schema if not exists ziina_mock;

create table if not exists ziina_mock.accounts (
  id                 text primary key,
  webhook_url        text,
  webhook_secret     text,
  drop_webhooks      boolean not null default false
);

create table if not exists ziina_mock.payment_intents (
  id           uuid primary key,
  account_id   text not null,
  operation_id uuid not null,
  amount       integer not null,
  currency_code text not null,
  message      text,
  status       text not null,
  test         boolean not null,
  success_url  text,
  cancel_url   text,
  failure_url  text,
  expiry       bigint,
  latest_error jsonb,
  card_details jsonb,
  drop_webhooks boolean not null default false,
  created_at   bigint not null
);

create table if not exists ziina_mock.refunds (
  id                uuid primary key,
  payment_intent_id uuid not null,
  amount            integer not null,
  currency_code     text not null,
  status            text not null,
  created_at        bigint not null
);

create table if not exists ziina_mock.deliveries (
  id          bigserial primary key,
  account_id  text not null,
  event       text not null,
  object_id   text not null,
  status      text not null,
  attempt     integer not null,
  outcome     text not null,
  http_status integer,
  created_at  timestamptz not null default now()
);
`;
