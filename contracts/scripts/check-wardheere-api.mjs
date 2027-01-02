import assert from "node:assert/strict";
import {readFile} from "node:fs/promises";
import ts from "typescript";
const calls=[];
let denyOrigin=false;
let rpcError=null;
globalThis.__wardheereApiTest={
 requireRole:async()=>({supabase:{rpc:async(name,args)=>{calls.push({name,args});return {data:{saved:true,id},error:rpcError};}},profile:{role:"receptionist"}}),
 sameOrigin:()=>{if(denyOrigin)throw new Error("origin");},
 json:(data,status=200)=>Response.json(data,{status}),
 failure:(_name,e)=>Response.json({error:"Invalid request"},{status:e instanceof SyntaxError?400:403}),
};
async function load(path){let source=await readFile(new URL(`../../${path}`,import.meta.url),"utf8");source=source.replace(/import\s*\{([^}]+)\}\s*from\s*"@\/lib\/(?:http|auth\/require-role)";/g,(_m,names)=>`const {${names}} = globalThis.__wardheereApiTest;`);let compiled=ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.ES2022}});return import(`data:text/javascript;base64,${Buffer.from(compiled.outputText).toString("base64")}`);}
const id="11111111-1111-4111-8111-111111111111",context={params:Promise.resolve({id})};
try{
 const folio=await load("app/api/staff/folio/[id]/route.ts"), halls=await load("app/api/staff/hall-accounts/[id]/route.ts"), accounts=await load("app/api/staff/hall-accounts/route.ts");
 for(const route of [folio,halls,accounts])for(const raw of ["null","[]","42",'"text"',"{"]){const res=await route.POST(new Request("https://example.test",{method:"POST",body:raw}),context);assert.equal(res.status,400);}
 assert.equal(calls.length,0);
 for(const [route,body] of [[folio,{action:"reverse",source:"room",payment:id,amount:5,reason:""}],[folio,{action:"deduct",kind:"apply",amount:-5,reason:"test"}],[halls,{action:"hall_change",reservation:"bad",change:"cancel",reason:"test"}],[halls,{action:"reverse",payment:id,amount:1,reason:""}]]){const res=await route.POST(new Request("https://example.test",{method:"POST",headers:{"Idempotency-Key":id},body:JSON.stringify(body)}),context);assert.equal(res.status,400);}
 assert.equal(calls.length,0);
 denyOrigin=true;let res=await halls.POST(new Request("https://example.test",{method:"POST",body:JSON.stringify({action:"payment",amount:1,note:""})}),context);assert.equal(res.status,403);assert.equal(calls.length,0);denyOrigin=false;
 res=await folio.POST(new Request("https://example.test",{method:"POST",body:JSON.stringify({action:"deduct",kind:"apply",amount:10,reason:"bill"})}),context);assert.equal(res.status,400);assert.equal(calls.length,0);
 res=await folio.POST(new Request("https://example.test",{method:"POST",headers:{"Idempotency-Key":id},body:JSON.stringify({action:"deduct",kind:"apply",amount:10,reason:"bill"})}),context);assert.equal(res.status,200);assert.equal(calls.at(-1).name,"wardheere_execute_once");assert.equal(calls.at(-1).args.p_operation,"deduct");assert.equal(calls.at(-1).args.p_request,id);
 res=await halls.POST(new Request("https://example.test",{method:"POST",headers:{"Idempotency-Key":id},body:JSON.stringify({action:"hall_change",reservation:id,change:"cancel",reason:"customer"})}),context);assert.equal(res.status,200);assert.equal(calls.at(-1).name,"wardheere_execute_once");assert.equal(calls.at(-1).args.p_operation,"hall_change");
 rpcError={code:"23P01"};res=await halls.POST(new Request("https://example.test",{method:"POST",headers:{"Idempotency-Key":id},body:JSON.stringify({action:"payment",amount:1,note:""})}),context);assert.equal(res.status,409);assert.equal((await res.json()).definitive,true);
 rpcError={code:"ETIMEDOUT"};res=await halls.POST(new Request("https://example.test",{method:"POST",headers:{"Idempotency-Key":id},body:JSON.stringify({action:"payment",amount:1,note:""})}),context);assert.equal(res.status,503);assert.equal((await res.json()).definitive,false);
 rpcError={code:"23505"};res=await accounts.POST(new Request("https://example.test",{method:"POST",headers:{"Idempotency-Key":id},body:JSON.stringify({name:"Test Guest",phone:""})}),context);assert.equal(res.status,503);assert.equal((await res.json()).definitive,false);
 console.log("PASS: hall and folio routes reject invalid forms and origins and dispatch valid staff actions.");
}finally{delete globalThis.__wardheereApiTest;}
