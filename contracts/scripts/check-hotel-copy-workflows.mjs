// Tests only a previously reconstructed, disposable local database, never the live project.
import {spawn,spawnSync} from 'node:child_process';
import assert from 'node:assert/strict';
if(process.env.WARDHEERE_TEST_CONTAINER!=='wardheere-isolated-test')throw new Error('An explicitly named disposable container is required.');
const dockerArgs=['exec','-i','wardheere-isolated-test','psql','-U','postgres','-d','postgres','-X','-q','-t','-A','-v','ON_ERROR_STOP=1'];
const admin='00000000-0000-4000-8000-000000000002', a='00000000-0000-4000-8000-000000000010', b='00000000-0000-4000-8000-000000000011';
const jwt=`set request.jwt.claim.sub='${admin}';\n`;
function sql(text,asStaff=true){const r=spawnSync('docker',dockerArgs,{input:(asStaff?jwt:'')+text,encoding:'utf8',maxBuffer:4*1024*1024});if(r.status!==0)throw new Error(r.stderr||r.stdout);return r.stdout.trim();}
const execute=(key,op,payload)=>`select public.wardheere_execute_once('${key}','${op}','${JSON.stringify(payload)}'::jsonb)`;
function start(query){const p=spawn('docker',dockerArgs,{stdio:['pipe','pipe','pipe']});let out='',err='',signal;const ready=new Promise((resolve,reject)=>signal={resolve,reject});let signalled=false;p.stdout.on('data',x=>{out+=x;if(!signalled&&out.includes('LOCKED')){signalled=true;signal.resolve();}});p.stderr.on('data',x=>err+=x);const done=new Promise((resolve,reject)=>{p.on('error',reject);p.on('close',code=>{if(!signalled)signal.reject(new Error(err||'First session failed'));resolve({code,out,err});});});p.stdin.end(jwt+query);return {ready,done};}
function follow(query){const p=spawn('docker',dockerArgs,{stdio:['pipe','pipe','pipe']});let out='',err='';p.stdout.on('data',x=>out+=x);p.stderr.on('data',x=>err+=x);const done=new Promise((resolve,reject)=>{p.on('error',reject);p.on('close',code=>resolve({code,out,err}));});p.stdin.end(jwt+query);return done;}
async function race(first,second){const one=start(`begin;\n${first};\n\\echo LOCKED\nselect pg_sleep(1.5);\ncommit;\n`);await one.ready;return Promise.all([one.done,follow(second+';\n')]);}
function fail(statement,pattern){const r=spawnSync('docker',dockerArgs,{input:jwt+statement,encoding:'utf8'});assert.notEqual(r.status,0);assert.match(r.stderr,pattern);}
// All identifiers and customer details are synthetic.
sql(`insert into public.room_types(id,name,capacity,base_price,booking_code) values ('00000000-0000-4000-8000-000000000020','Test VIP',2,100,'vip');
insert into public.rooms(id,room_number,room_type_id) values ('00000000-0000-4000-8000-000000000021','T-1','00000000-0000-4000-8000-000000000020'),('00000000-0000-4000-8000-000000000022','T-2','00000000-0000-4000-8000-000000000020');
insert into public.guests(id,booking_name,booking_phone) values ('00000000-0000-4000-8000-000000000031','Test Guest A',''),('00000000-0000-4000-8000-000000000032','Test Guest B','');
insert into public.bookings(id,guest_id,room_id,check_in,check_out,guests_count,status) values ('${a}','00000000-0000-4000-8000-000000000031','00000000-0000-4000-8000-000000000021',current_date,current_date+1,2,'confirmed'),('${b}','00000000-0000-4000-8000-000000000032','00000000-0000-4000-8000-000000000022',current_date,current_date+1,2,'confirmed');`,false);
const deposit={owner:a,kind:'collection',amount:100,description:'Synthetic deposit'}, key='00000000-0000-4000-8000-000000000101';
let [first,second]=await race(execute(key,'folio_entry',deposit),execute(key,'folio_entry',deposit));
assert.equal(first.code,0,first.err);assert.equal(second.code,0,second.err);
assert.equal(sql(`select count(*) from public.deposit_transactions where booking_id='${a}' and kind='collection'`),'1');
fail(execute(key,'folio_entry',{...deposit,amount:99}),/another action/i);
sql(`update public.bookings set status='checked_in' where id='${a}';`);
sql(execute('00000000-0000-4000-8000-000000000102','folio_entry',{owner:b,kind:'collection',amount:100,description:'Synthetic deposit'}));
sql(`update public.bookings set status='checked_in' where id='${b}';`);
// Verify price snapshots and linked restaurant items against the hotel's actual triggers.
sql(`insert into public.food_menu(id,name,category,price,is_available) values ('00000000-0000-4000-8000-000000000041','Test meal','Test',15,true);
insert into public.food_orders(id,booking_id,menu_id,quantity,unit_price,item_name,created_by) values ('00000000-0000-4000-8000-000000000042','${a}','00000000-0000-4000-8000-000000000041',1,0,'placeholder','${admin}');`);
let bill=JSON.parse(sql(`select public.wardheere_bill('${a}')`));assert.equal(Number(bill.total),115);assert.equal(Number(bill.deposit_held),100);
const pay={owner:a,kind:'payment',amount:30,description:'Synthetic cash'};
[first,second]=await race(execute('00000000-0000-4000-8000-000000000103','folio_entry',pay),execute('00000000-0000-4000-8000-000000000103','folio_entry',pay));
assert.equal(first.code,0,first.err);assert.equal(second.code,0,second.err);assert.equal(sql(`select count(*) from public.stay_payments where booking_id='${a}'`),'1');
const d1={owner:a,kind:'apply',amount:70,reason:'Synthetic deposit allocation 1'},d2={...d1,reason:'Synthetic deposit allocation 2'};
[first,second]=await race(execute('00000000-0000-4000-8000-000000000104','deduct',d1),execute('00000000-0000-4000-8000-000000000105','deduct',d2));
assert.equal(first.code,0,first.err);assert.notEqual(second.code,0);assert.match(second.err,/exceeds deposit/i);
bill=JSON.parse(sql(`select public.wardheere_bill('${a}')`));assert.equal(Number(bill.deposit_held),30);assert.equal(Number(bill.balance),15);
const p=bill.payments.find(x=>x.source==='stay').id,rev={owner:a,source:'stay',payment:p,amount:10,reason:'Synthetic reversal'};
[first,second]=await race(execute('00000000-0000-4000-8000-000000000106','reverse',rev),execute('00000000-0000-4000-8000-000000000106','reverse',rev));
assert.equal(first.code,0,first.err);assert.equal(second.code,0,second.err);bill=JSON.parse(sql(`select public.wardheere_bill('${a}')`));assert.equal(Number(bill.balance),25);
const account=JSON.parse(sql(execute('00000000-0000-4000-8000-000000000107','create_hall_account',{name:'Synthetic hall customer',phone:''}))).id;
const hall1={owner:a,hall:1,event:'party',start:'2031-01-01T09:00:00+03:00',end:'2031-01-01T11:00:00+03:00',monthly:false,amount:40};
const hall2={...hall1,owner:account};
[first,second]=await race(execute('00000000-0000-4000-8000-000000000108','room_hall',hall1),execute('00000000-0000-4000-8000-000000000109','hall_only',hall2));
assert.equal(first.code,0,first.err);assert.notEqual(second.code,0);assert.match(second.err,/conflicting key|exclusion constraint/i);
assert.equal(sql("select count(*) from public.wardheere_action_requests where request_id='00000000-0000-4000-8000-000000000109'"),'0');
const hallOnly={...hall2,hall:2};sql(execute('00000000-0000-4000-8000-000000000110','hall_only',hallOnly));
let hallBill=JSON.parse(sql(`select public.wardheere_hall_bill('${account}')`));assert.equal(Number(hallBill.total),40);
sql(execute('00000000-0000-4000-8000-000000000111','hall_payment',{owner:account,amount:40,note:'Synthetic payment'}));
const change={owner:account,reservation:hallBill.halls[0].id,change:'cancel',reason:'Synthetic cancellation',hall:null,event:null,start:null,end:null,amount:null};
sql(execute('00000000-0000-4000-8000-000000000112','hall_change',change));hallBill=JSON.parse(sql(`select public.wardheere_hall_bill('${account}')`));assert.equal(Number(hallBill.balance),-40);
const report=JSON.parse(sql("select public.wardheere_management_report((now() at time zone 'Africa/Mogadishu')::date,((now() at time zone 'Africa/Mogadishu')::date+1))"));
assert.equal(Number(report.hall_booked),80);assert.equal(Number(report.hall_cancelled_adjustment),40);assert.equal(Number(report.stay_payments),30);assert.equal(Number(report.hall_payments),40);assert.equal(Number(report.payment_reversals),10);assert.equal(Number(report.deposit_collected),200);assert.equal(Number(report.deposit_applied),70);
const monthly={owner:account,hall:2,event:'seminar',start:'2031-02-01T09:00:00+03:00',end:'2031-02-01T10:00:00+03:00',monthly:true,amount:280};
sql(execute('00000000-0000-4000-8000-000000000120','hall_only',monthly));
hallBill=JSON.parse(sql(`select public.wardheere_hall_bill('${account}')`));assert.equal(hallBill.halls.length,28);assert.equal(hallBill.entitlements.length,1);
const edit={owner:account,reservation:hallBill.halls[0].id,change:'edit',reason:'Synthetic reschedule',hall:2,event:'seminar',start:'2031-03-01T09:00:00+03:00',end:'2031-03-01T10:00:00+03:00',amount:310};
sql(execute('00000000-0000-4000-8000-000000000121','hall_change',edit));sql(execute('00000000-0000-4000-8000-000000000121','hall_change',edit));
hallBill=JSON.parse(sql(`select public.wardheere_hall_bill('${account}')`));assert.equal(hallBill.halls.length,31);assert.equal(hallBill.entitlements.length,1);assert.equal(Number(hallBill.total),310);
assert.equal(sql("select count(*) from public.wardheere_hall_audit where reason='Synthetic reschedule'"),'28');
sql(execute('00000000-0000-4000-8000-000000000122','hall_change',{owner:account,reservation:hallBill.halls[0].id,change:'cancel',reason:'Synthetic series cancellation',hall:null,event:null,start:null,end:null,amount:null}));
hallBill=JSON.parse(sql(`select public.wardheere_hall_bill('${account}')`));assert.equal(hallBill.halls.length,0);assert.equal(hallBill.entitlements.length,0);assert.equal(Number(hallBill.total),0);
sql(execute('00000000-0000-4000-8000-000000000123','deduct',{owner:b,kind:'charge',amount:20,reason:'Synthetic damage'}));
let billB=JSON.parse(sql(`select public.wardheere_bill('${b}')`));assert.equal(Number(billB.total),120);assert.equal(Number(billB.paid),20);assert.equal(Number(billB.deposit_held),80);
const reused='00000000-0000-4000-8000-000000000124',before={owner:b,kind:'laundry',amount:1,description:'Synthetic original'},after={...before,description:'Synthetic changed'};
[first,second]=await race(execute(reused,'folio_entry',before),execute(reused,'folio_entry',after));assert.equal(first.code,0,first.err);assert.notEqual(second.code,0);assert.match(second.err,/another action/i);
assert.equal(sql("select count(*) from public.stay_charges where description='Synthetic changed'"),'0');
sql(`insert into public.payment_submissions(id,booking_id,submitted_by,object_path,amount,status,reviewed_at) values ('00000000-0000-4000-8000-000000000051','${b}','${admin}','synthetic/receipt',100,'approved',now());`);
const approvedReverse={owner:b,source:'room',payment:'00000000-0000-4000-8000-000000000051',amount:15,reason:'Synthetic approved-payment reversal'};
sql(execute('00000000-0000-4000-8000-000000000126','reverse',approvedReverse));sql(execute('00000000-0000-4000-8000-000000000126','reverse',approvedReverse));
billB=JSON.parse(sql(`select public.wardheere_bill('${b}')`));assert.equal(Number(billB.total),121);assert.equal(Number(billB.paid),105);assert.equal(Number(billB.balance),16);
const hallPayment=hallBill.payments.find(x=>x.source==='hall').id;
const reverseHall={owner:account,source:'hall',payment:hallPayment,amount:40,reason:'Synthetic refund'};
sql(execute('00000000-0000-4000-8000-000000000113','reverse',reverseHall));
sql(execute('00000000-0000-4000-8000-000000000113','reverse',reverseHall));
assert.equal(Number(JSON.parse(sql(`select public.wardheere_hall_bill('${account}')`)).balance),0);
bill=JSON.parse(sql(`select public.wardheere_bill('${a}')`));assert.equal(Number(bill.total),155);assert.equal(Number(bill.balance),65);
sql(execute('00000000-0000-4000-8000-000000000114','folio_entry',{owner:a,kind:'payment',amount:65,description:'Synthetic final payment'}));
sql(execute('00000000-0000-4000-8000-000000000115','folio_entry',{owner:a,kind:'refund',amount:30,description:'Synthetic refund'}));
const checkout=execute('00000000-0000-4000-8000-000000000116','checkout',{owner:a});
sql(checkout);sql(checkout);
assert.equal(sql(`select status from public.bookings where id='${a}'`),'checked_out');
assert.equal(sql(`select count(*) from public.wardheere_action_requests where request_id='00000000-0000-4000-8000-000000000116'`),'1');
const finalReport=JSON.parse(sql("select public.wardheere_management_report((now() at time zone 'Africa/Mogadishu')::date,((now() at time zone 'Africa/Mogadishu')::date+1))"));
for(const [field,value] of Object.entries({hall_booked:670,hall_cancelled_adjustment:630,hall_net_change:40,room_approved_payments:100,stay_payments:95,hall_payments:40,payment_reversals:65,net_external_payments:170,deposit_collected:200,deposit_refunded:30,deposit_applied:70,deposit_new_charge:20}))assert.equal(Number(finalReport[field]),value,field);
// Exercise the same RPC as the application role, rather than only as postgres.
const staffResult=JSON.parse(sql(`set role authenticated; ${execute('00000000-0000-4000-8000-000000000117','create_hall_account',{name:'Authenticated test customer',phone:''})}`));
assert.equal(staffResult.saved,true);
sql(`insert into auth.users(id,email,email_confirmed_at,raw_app_meta_data,raw_user_meta_data) values ('00000000-0000-4000-8000-000000000003','test-reception@example.invalid',now(),'{"role":"receptionist"}','{"full_name":"Test Reception"}');`,false);
fail(`set request.jwt.claim.sub='00000000-0000-4000-8000-000000000003'; set role authenticated; ${execute(key,'folio_entry',deposit)};`,/another action/i);
fail(`set request.jwt.claim.sub='00000000-0000-4000-8000-000000000003'; set role authenticated; select public.wardheere_management_report(current_date,current_date+1);`,/administrator access/i);
fail(`set request.jwt.claim.sub='00000000-0000-4000-8000-000000000001'; set role authenticated; select public.wardheere_bill('${b}');`,/staff access/i);
fail(`set request.jwt.claim.sub='00000000-0000-4000-8000-000000000001'; set role authenticated; ${execute('00000000-0000-4000-8000-000000000125','create_hall_account',{name:'Forbidden guest',phone:''})};`,/staff access/i);
fail(`set role authenticated; select * from public.wardheere_action_requests;`,/permission denied/i);
fail(`set role authenticated; select public.wardheere_entry('${a}','payment',1,'bypass');`,/permission denied/i);
fail(`set role anon; select public.wardheere_execute_once('00000000-0000-4000-8000-000000000199','folio_entry','{}'::jsonb);`,/permission denied/i);
console.log('PASS: real reconstructed hotel triggers, staff financial actions, reports, authorization and independent-session concurrency using synthetic records.');

