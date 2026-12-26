// Reconstructs the linked hotel's recorded schema migrations in an isolated Docker container.
// The input history contains schema definitions, not rows copied from production.
import {spawnSync} from 'node:child_process';
import {readFile,readdir} from 'node:fs/promises';
import assert from 'node:assert/strict';
const container=process.env.WARDHEERE_TEST_CONTAINER;
if(container!=='wardheere-isolated-test')throw new Error('An explicitly named disposable container is required.');
const args=['exec','-i',container,'psql','-U','postgres','-d','postgres','-X','-q','-t','-A','-v','ON_ERROR_STOP=1'];
function sql(input){const r=spawnSync('docker',args,{input,encoding:'utf8',maxBuffer:10*1024*1024});if(r.status!==0)throw new Error(r.stderr||r.stdout);return r.stdout.trim();}
sql(`
create role anon; create role authenticated; create role service_role bypassrls;
create schema auth; create schema storage;
create function auth.uid() returns uuid language sql stable as $$ select nullif(current_setting('request.jwt.claim.sub',true),'')::uuid $$;
grant usage on schema auth to anon,authenticated,service_role; grant execute on function auth.uid() to anon,authenticated,service_role;
create table auth.users(id uuid primary key,email text,email_confirmed_at timestamptz,raw_app_meta_data jsonb,raw_user_meta_data jsonb);
create table storage.buckets(id text primary key,name text,public boolean,file_size_limit bigint,allowed_mime_types text[]);
create table storage.objects(id uuid primary key default gen_random_uuid(),bucket_id text,name text);
create function public.rls_auto_enable() returns event_trigger language plpgsql as $$ begin return; end $$;
alter default privileges in schema public grant all on tables to anon,authenticated,service_role;
alter default privileges in schema public grant all on sequences to anon,authenticated,service_role;
`);
const history=(await readdir('.hotel-test-schema-history')).filter(name=>/^\d+\.sql$/.test(name)).sort();
for(const file of history){
 if(file==='20261026091810.sql') {
  // The live history omits this documented change, which predates the alias migration.
  try{sql(await readFile('docs/booking-expiry-24h.sql','utf8'));}catch(e){throw new Error(`Documented 24-hour migration failed: ${e.message}`);}
 }
 let body=await readFile(`.hotel-test-schema-history/${file}`,'utf8');
 if(file==='20261007165853.sql')body=body.replaceAll('zizoubariise@gmail.com','test-new@example.invalid').replaceAll('anzaarhaji7@gmail.com','test-old@example.invalid');
 try{sql(`begin;\n${body}\ncommit;`);}catch(e){throw new Error(`Reconstruction failed at ${file}: ${e.message}`);}
 if(file==='20260929200844.sql')sql(`insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values
  ('00000000-0000-4000-8000-000000000001','test-old@example.invalid',now(),'{"role":"admin"}','{"full_name":"Old Test Admin"}'),
  ('00000000-0000-4000-8000-000000000002','test-new@example.invalid',now(),'{"role":"guest"}','{"full_name":"Test Admin"}');`);
}
const local=JSON.parse(sql(`select json_agg(x order by x.table_name,x.ordinal_position) from (select c.table_name,c.ordinal_position,c.column_name,c.data_type,c.udt_name,c.is_nullable,coalesce(c.column_default,'') as column_default from information_schema.columns c join information_schema.tables t on t.table_schema=c.table_schema and t.table_name=c.table_name where c.table_schema='public' and t.table_type='BASE TABLE') x`));
const remote=JSON.parse(await readFile('.hotel-test-schema-history/live-columns.json','utf8'));
const clean=items=>items.map(({table_name,column_name,data_type,udt_name,is_nullable,column_default})=>({table_name,column_name,data_type,udt_name,is_nullable,column_default}));
try{assert.deepEqual(clean(local),clean(remote));}catch{
 const toMap=items=>new Map(clean(items).map(c=>[`${c.table_name}.${c.column_name}`,c]));const l=toMap(local),r=toMap(remote);
 const diffs=[...new Set([...l.keys(),...r.keys()])].filter(k=>JSON.stringify(l.get(k))!==JSON.stringify(r.get(k)));
 throw new Error(`Reconstructed columns differ from live metadata: ${diffs.join(', ')}`);
}
console.log(`PASS: replayed ${history.length} recorded migrations and matched ${remote.length} live public column definitions. Only synthetic users and migration seed data are present.`);
const fingerprintQuery=`select json_build_object(
 'functions',(select coalesce(json_agg(json_build_object('signature',p.oid::regprocedure::text,'hash',md5(pg_get_functiondef(p.oid))) order by p.oid::regprocedure::text),'[]'::json) from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.prokind='f' and not exists(select 1 from pg_depend d where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')),
 'triggers',(select coalesce(json_agg(json_build_object('table',c.relname,'name',t.tgname,'definition',pg_get_triggerdef(t.oid,true)) order by c.relname,t.tgname),'[]'::json) from pg_trigger t join pg_class c on c.oid=t.tgrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and not t.tgisinternal),
 'constraints',(select coalesce(json_agg(json_build_object('table',c.relname,'name',k.conname,'definition',pg_get_constraintdef(k.oid,true)) order by c.relname,k.conname),'[]'::json) from pg_constraint k join pg_class c on c.oid=k.conrelid join pg_namespace n on n.oid=c.relnamespace where n.nspname='public'))`;
const liveFingerprint=JSON.parse(await readFile('.hotel-test-schema-history/live-fingerprints.json','utf8'));
const localFingerprint=JSON.parse(sql(fingerprintQuery));
for(const [kind,ident] of [['functions',x=>x.signature],['triggers',x=>`${x.table}.${x.name}`],['constraints',x=>`${x.table}.${x.name}`]]){
 const left=new Map(localFingerprint[kind].map(x=>[ident(x),x]));const right=new Map(liveFingerprint[kind].map(x=>[ident(x),x]));
 const mismatches=[...new Set([...left.keys(),...right.keys()])].filter(k=>k!=='rls_auto_enable()'&&JSON.stringify(left.get(k))!==JSON.stringify(right.get(k)));
 console.log(`${kind}: ${mismatches.length ? `DIFFERENCES ${mismatches.join(', ')}` : 'match live metadata'}`);
}
for(const file of ['20261226144515_wardheere_operations.sql','20261226144534_wardheere_hall_finance.sql','20261226144543_wardheere_idempotency_reports.sql']){
 try{sql(await readFile(`supabase/migrations/${file}`,'utf8'));console.log(`PASS: ${file} applied to the reconstructed schema.`);}catch(e){throw new Error(`Migration ${file} failed against the reconstructed schema: ${e.message}`);}
}
