import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
const { PGlite } = await import(process.env.WARDHEERE_PGLITE_MODULE ? pathToFileURL(process.env.WARDHEERE_PGLITE_MODULE).href : "@electric-sql/pglite");

const sql = await readFile(new URL("../../supabase/migrations/20261226144553_wardheere_rates_contact.sql", import.meta.url), "utf8");
const db = new PGlite();
try {
  await db.exec(`
    create table room_types (id integer generated always as identity primary key, name text unique not null, description text, capacity integer not null, base_price numeric not null, booking_code text unique);
    create table rooms (id integer primary key, room_type_id integer references room_types, price_override numeric);
    create table bookings (id integer primary key, total_amount numeric);
    create table hotel_settings (id integer primary key, name text, address text, phone text, email text, payment_instructions text);
    insert into room_types(name,capacity,base_price,booking_code) values
      ('Single room',1,99,'single'), ('Double room',2,88,'double'), ('VIP room',2,120,'vip');
    insert into rooms values (1,1,70), (2,2,80), (3,3,130);
    insert into bookings values (1,198);
    insert into hotel_settings values (1,'Hotel Wardheere','old','old','owner@example.test','keep');
  `);
  await db.exec(sql);
  await db.exec(sql);
  const types = (await db.query("select booking_code,base_price from room_types order by booking_code")).rows;
  assert.deepEqual(types.map(x => [x.booking_code, Number(x.base_price)]), [["double",40],["single",25],["vip",50]]);
  const rooms = (await db.query("select id,price_override from rooms order by id")).rows;
  assert.deepEqual(rooms.map(x => [x.id, x.price_override === null ? null : Number(x.price_override)]), [[1,null],[2,null],[3,null]]);
  assert.equal(Number((await db.query("select total_amount from bookings")).rows[0].total_amount),198);
  const settings = (await db.query("select * from hotel_settings")).rows[0];
  assert.equal(settings.phone, "617667792");
  assert.equal(settings.address, "Makah al Mukaramah, Mogadishu, Somalia");
  assert.equal(settings.email, "owner@example.test");
  assert.equal(settings.payment_instructions, "keep");
  await db.exec("delete from rooms; delete from room_types");
  await db.exec(sql);
  assert.equal(Number((await db.query("select count(*) as n from room_types")).rows[0].n), 3);
  assert.equal(Number((await db.query("select count(*) as n from rooms")).rows[0].n), 0);
  await db.exec("delete from room_types; insert into room_types(name,capacity,base_price,booking_code) values ('Single room',2,75,'vip')");
  await assert.rejects(db.exec(sql), /different booking code/);
  await db.exec("rollback");
  assert.equal(Number((await db.query("select base_price from room_types where booking_code='vip'")).rows[0].base_price),75);
  console.log("Rate/contact migration passed: existing and empty inventory, idempotency, conflict guard, booking snapshots and VIP rate.");
} finally { await db.close(); }
