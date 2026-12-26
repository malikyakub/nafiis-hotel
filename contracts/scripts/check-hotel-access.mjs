import {spawnSync} from 'node:child_process';
import {readFile} from 'node:fs/promises';
if(process.env.WARDHEERE_TEST_CONTAINER!=='wardheere-isolated-test')throw new Error('An explicitly named disposable container is required.');
const query=`select json_build_object('tables',(select coalesce(json_agg(json_build_object('table',c.relname,'rls',c.relrowsecurity,'anon_select',has_table_privilege('anon',c.oid,'SELECT'),'anon_insert',has_table_privilege('anon',c.oid,'INSERT'),'authenticated_select',has_table_privilege('authenticated',c.oid,'SELECT'),'authenticated_insert',has_table_privilege('authenticated',c.oid,'INSERT'),'authenticated_update',has_table_privilege('authenticated',c.oid,'UPDATE'),'authenticated_delete',has_table_privilege('authenticated',c.oid,'DELETE')) order by c.relname),'[]'::json) from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relkind='r'), 'policies',(select coalesce(json_agg(json_build_object('table',tablename,'policy',policyname,'permissive',permissive,'roles',roles,'cmd',cmd,'qual',qual,'with_check',with_check) order by tablename,policyname),'[]'::json) from pg_policies where schemaname='public'))`;
const r=spawnSync('docker',['exec','-i','wardheere-isolated-test','psql','-U','postgres','-d','postgres','-X','-q','-t','-A','-v','ON_ERROR_STOP=1'],{input:query,encoding:'utf8',maxBuffer:4*1024*1024});if(r.status!==0)throw new Error(r.stderr);
const local=JSON.parse(r.stdout.trim()), live=JSON.parse(await readFile('.hotel-test-schema-history/live-access.json','utf8'));
for(const [kind,id] of [['tables',x=>x.table],['policies',x=>`${x.table}.${x.policy}`]]){
 const l=new Map(local[kind].map(x=>[id(x),x])),r=new Map(live[kind].map(x=>[id(x),x]));
 const diff=[...r.keys()].filter(k=>JSON.stringify(l.get(k))!==JSON.stringify(r.get(k)));
 console.log(`${kind}: ${diff.length?`DIFFERENCES ${diff.join(', ')}`:'match live metadata'}`);
}
