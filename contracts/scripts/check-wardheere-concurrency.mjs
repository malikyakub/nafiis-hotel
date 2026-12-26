// Runs only against an explicitly named, disposable local Docker container.
import {spawn, spawnSync} from "node:child_process";
import {readFile} from "node:fs/promises";
import assert from "node:assert/strict";
const container=process.env.WARDHEERE_TEST_CONTAINER;
if(container!=="wardheere-isolated-test")throw new Error("Set WARDHEERE_TEST_CONTAINER to the disposable test container.");
const args=["exec","-i",container,"psql","-U","postgres","-d","postgres","-X","-q","-t","-A","-v","ON_ERROR_STOP=1"];
function sql(text){const r=spawnSync("docker",args,{input:text,encoding:"utf8",maxBuffer:4*1024*1024});if(r.status!==0)throw new Error(r.stderr||r.stdout);return r.stdout.trim();}
const fixture=`
create role anon; create role authenticated; create schema auth;
create function auth.uid() returns uuid language sql stable as $$ select '00000000-0000-0000-0000-000000000001'::uuid $$;
create function public.auth_role() returns text language sql stable as $$ select 'admin'::text $$;
create table public.profiles(id uuid primary key, role text not null default 'admin', is_active boolean not null default true);
insert into public.profiles(id) values ('00000000-0000-0000-0000-000000000001');
create table public.room_types(id uuid primary key default gen_random_uuid(), booking_code text, capacity integer, constraint room_types_booking_code_check check(booking_code in ('ocean','garden','family')));
create table public.bookings(id uuid primary key,reference text,status text,total_amount numeric,departure_time time);
create table public.food_orders(id uuid primary key default gen_random_uuid(),booking_id uuid references public.bookings(id),item_name text,quantity integer,unit_price numeric,status text);
create table public.payment_submissions(id uuid primary key default gen_random_uuid(),booking_id uuid references public.bookings(id),amount numeric,status text,created_at timestamptz default now(),reviewed_at timestamptz);
create function public.hotel_management_report(date,date) returns jsonb language sql as $$ select '{}'::jsonb $$;
create function public.create_checkout_booking(p_request_key text,p_requester_hash text,p_customer uuid,p_name text,p_phone text,p_email text,p_room_type text,p_check_in date,p_check_out date,p_guests integer,p_arrival time,p_departure time) returns jsonb language plpgsql as $$ begin if p_room_type not in ('any','ocean','garden','family') then raise exception 'invalid'; end if; perform 1 from public.room_types t where (p_room_type='any' or t.booking_code=p_room_type); return '{}'::jsonb; end $$;
`;
sql(fixture);
for(const name of ["20261226144515_wardheere_operations.sql","20261226144534_wardheere_hall_finance.sql","20261226144543_wardheere_idempotency_reports.sql"])sql(await readFile(`supabase/migrations/${name}`,"utf8"));
const a="00000000-0000-0000-0000-000000000010",b="00000000-0000-0000-0000-000000000011";
sql(`insert into public.bookings(id,reference,status,total_amount) values ('${a}','A','confirmed',100),('${b}','B','confirmed',100);
select public.wardheere_entry('${a}','collection',100,''); select public.wardheere_entry('${b}','collection',100,'');
update public.bookings set status='checked_in' where id in ('${a}','${b}');`);
function start(query){
 const p=spawn("docker",args,{stdio:["pipe","pipe","pipe"]}); let out="",err=""; let mark;
 const ready=new Promise((resolve,reject)=>{mark={resolve,reject};});let signalled=false;
 p.stdout.on("data",x=>{out+=x.toString();if(!signalled&&out.includes("LOCKED")){signalled=true;mark.resolve();}});
 p.stderr.on("data",x=>{err+=x.toString();});
 const done=new Promise((resolve,reject)=>{p.on("error",reject);p.on("close",code=>{if(!signalled)mark.reject(new Error(err||"First session failed before lock"));resolve({code,out,err});});});
 p.stdin.end(query);return {ready,done};
}
function follow(query){const p=spawn("docker",args,{stdio:["pipe","pipe","pipe"]});let out="",err="";p.stdout.on("data",x=>out+=x.toString());p.stderr.on("data",x=>err+=x.toString());const done=new Promise((resolve,reject)=>{p.on("error",reject);p.on("close",code=>resolve({code,out,err}));});p.stdin.end(query);return done;}
async function race(first,second){const one=start(`begin;\n${first};\n\\echo LOCKED\nselect pg_sleep(1.5);\ncommit;\n`);await one.ready;const two=follow(second+";\n");return Promise.all([one.done,two]);}
const execute=(key,op,payload)=>`select public.wardheere_execute_once('${key}','${op}','${JSON.stringify(payload)}'::jsonb)`;
const key="00000000-0000-4000-8000-000000000101",entry={owner:a,kind:"laundry",amount:5,description:"Concurrent retry"};
let [first,second]=await race(execute(key,"folio_entry",entry),execute(key,"folio_entry",entry));
assert.equal(first.code,0,first.err);assert.equal(second.code,0,second.err);
assert.equal(sql("select count(*) from public.stay_charges where description='Concurrent retry'"),"1");
assert.equal(sql(`select count(*) from public.wardheere_action_requests where request_id='${key}'`),"1");
const otherKey="00000000-0000-4000-8000-000000000102";
[first,second]=await race(execute(otherKey,"folio_entry",{...entry,description:"Original"}),execute(otherKey,"folio_entry",{...entry,description:"Different"}));
assert.equal(first.code,0,first.err);assert.notEqual(second.code,0);assert.match(second.err,/another action/i);
assert.equal(sql("select count(*) from public.stay_charges where description='Different'"),"0");
const h1={owner:a,hall:1,event:"party",start:"2028-01-01T09:00:00+03",end:"2028-01-01T11:00:00+03",monthly:false,amount:20};
const h2={...h1,owner:b};
[first,second]=await race(execute("00000000-0000-4000-8000-000000000103","room_hall",h1),execute("00000000-0000-4000-8000-000000000104","room_hall",h2));
assert.equal(first.code,0,first.err);assert.notEqual(second.code,0);assert.match(second.err,/conflicting key|exclusion constraint/i);
assert.equal(sql("select count(*) from public.hall_reservations where not cancelled and hall=1"),"1");
assert.equal(sql("select count(*) from public.wardheere_action_requests where request_id='00000000-0000-4000-8000-000000000104'"),"0");
const d1={owner:b,kind:"apply",amount:70,reason:"Concurrent deposit 1"},d2={...d1,reason:"Concurrent deposit 2"};
[first,second]=await race(execute("00000000-0000-4000-8000-000000000105","deduct",d1),execute("00000000-0000-4000-8000-000000000106","deduct",d2));
assert.equal(first.code,0,first.err);assert.notEqual(second.code,0);assert.match(second.err,/exceeds deposit/i);
assert.equal(sql(`select (public.wardheere_bill('${b}')->>'deposit_held')::numeric`),"30.00");
assert.equal(sql(`select count(*) from public.wardheere_deposit_deductions where booking_id='${b}'`),"1");
console.log("PASS: PostgreSQL 17 independent sessions serialized duplicate keys, rejected changed payloads, prevented hall conflicts, and prevented concurrent deposit overspending.");
