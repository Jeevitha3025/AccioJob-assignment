import { readFileSync, mkdirSync } from "node:fs";
import { PGlite } from "@electric-sql/pglite";
import pg from "pg";
import { config } from "./config.ts";

export type Query = <T = any>(sql: string, params?: unknown[]) => Promise<T[]>;
export interface Db {
  q: Query;
  tx<T>(fn: (q: Query) => Promise<T>): Promise<T>;
  close(): Promise<void>;
}

const SCHEMA = `
create table if not exists users (
  id serial primary key, email text unique not null, password_hash text not null, name text not null default '',
  address text not null default '', city text not null, lat float8 not null, lng float8 not null,
  diet text not null check (diet in ('veg','jain','eggetarian','nonveg')),
  allergens jsonb not null default '[]', budget int not null default 500);
create table if not exists tokens (
  token_hash text primary key, user_id int not null references users(id) on delete cascade, expires_at timestamptz not null);
create table if not exists restaurants (
  id text primary key, name text not null, city text not null, cuisine text not null, description text not null,
  lat float8 not null, lng float8 not null, rating float8 not null, open_hours text not null,
  is_open boolean not null, price_band int not null);
create table if not exists dishes (
  id text primary key, restaurant_id text not null references restaurants(id), name text not null, veg_type text not null,
  jain_friendly boolean not null, spice_level int not null, allergens jsonb not null, price int not null,
  prep_minutes int not null, rating float8 not null);
create index if not exists dishes_restaurant on dishes(restaurant_id);
create table if not exists cart_items (
  user_id int not null references users(id) on delete cascade, dish_id text not null references dishes(id),
  qty int not null check (qty between 1 and 50), primary key (user_id, dish_id));
create table if not exists confirmations (
  id text primary key, user_id int not null references users(id) on delete cascade, cart_hash text not null,
  total int not null, expires_at timestamptz not null, used_at timestamptz);
create table if not exists orders (
  id text primary key, user_id int not null references users(id) on delete cascade,
  restaurant_id text not null references restaurants(id), items jsonb not null, total int not null,
  status text not null, eta_minutes int not null, address text not null,
  created_at timestamptz not null default now());
create index if not exists orders_user on orders(user_id, created_at desc);
alter table orders add column if not exists discount int not null default 0;
create table if not exists conversations (
  user_id int not null references users(id) on delete cascade, id text not null, data jsonb not null,
  primary key (user_id, id));
create table if not exists groups (
  id text primary key, host_id int not null references users(id) on delete cascade,
  restaurant_id text not null references restaurants(id), status text not null default 'open',
  order_id text, created_at timestamptz not null default now());
create table if not exists group_items (
  group_id text not null references groups(id) on delete cascade, member_key text not null, member_name text not null,
  dish_id text not null references dishes(id), qty int not null check (qty between 1 and 20),
  primary key (group_id, member_key, dish_id));
alter table conversations add column if not exists updated_at timestamptz not null default now();
`;

const readData = (name: string) => readFileSync(new URL(`../data/${name}`, import.meta.url), "utf8");

async function seed(q: Query) {
  const [{ n }] = await q<{ n: number }>("select count(*)::int as n from dishes");
  if (n > 0) return;
  await q(`insert into restaurants select * from jsonb_populate_recordset(null::restaurants, $1::jsonb) on conflict do nothing`,
    [readData("restaurants.json")]);
  await q(`insert into dishes select * from jsonb_populate_recordset(null::dishes, $1::jsonb) on conflict do nothing`,
    [readData("dishes.json")]);
}

export async function openDb(dir: string | null = config.dataDir, url = config.databaseUrl): Promise<Db> {
  let db: Db;
  if (url) {
    const pool = new pg.Pool({ connectionString: url });
    pool.on("error", (e) => console.error("postgres", e.message));
    db = {
      q: async (sql, params) => (await pool.query(sql, params as any[])).rows,
      async tx(fn) {
        const c = await pool.connect();
        try {
          await c.query("begin");
          const out = await fn(async (sql, params) => (await c.query(sql, params as any[])).rows);
          await c.query("commit");
          return out;
        } catch (e) {
          await c.query("rollback");
          throw e;
        } finally {
          c.release();
        }
      },
      close: () => pool.end(),
    };
    for (const stmt of SCHEMA.split(";").filter((s) => s.trim())) await db.q(stmt);
  } else {
    if (dir) mkdirSync(dir, { recursive: true });
    const lite = new PGlite(dir ?? undefined);
    await lite.exec(SCHEMA);
    db = {
      q: async (sql, params) => (await lite.query(sql, params)).rows as any[],
      tx: (fn) => lite.transaction((t) => fn(async (sql, params) => (await t.query(sql, params)).rows as any[])) as any,
      close: () => lite.close(),
    };
  }
  await seed(db.q);
  return db;
}
