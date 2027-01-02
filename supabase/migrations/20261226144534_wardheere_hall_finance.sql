begin;
-- Hall-only accounts share the same hall schedule as hotel stays.
create table public.hall_accounts (
 id uuid primary key default gen_random_uuid(),
 reference text unique not null default ('H-' || upper(substr(replace(gen_random_uuid()::text,'-',''),1,12))),
 customer_name text not null check (length(trim(customer_name)) between 2 and 120),
 phone text not null default '' check (length(phone)<=30),
 created_at timestamptz not null default now(), created_by uuid not null references public.profiles(id)
);
alter table public.hall_reservations alter column booking_id drop not null;
alter table public.hall_reservations add column hall_account_id uuid references public.hall_accounts(id);
alter table public.hall_reservations add constraint hall_owner_check check ((booking_id is null) <> (hall_account_id is null));
alter table public.hospitality_entitlements alter column booking_id drop not null;
alter table public.hospitality_entitlements add column hall_account_id uuid references public.hall_accounts(id);
alter table public.hospitality_entitlements add column revoked_at timestamptz;
alter table public.hospitality_entitlements add constraint hospitality_owner_check check ((booking_id is null) <> (hall_account_id is null));
create table public.hall_account_payments (
 id uuid primary key default gen_random_uuid(), hall_account_id uuid not null references public.hall_accounts(id),
 amount numeric(12,2) not null check(amount>0), note text not null default '',
 created_by uuid not null references public.profiles(id), created_at timestamptz not null default now()
);
create table public.wardheere_payment_reversals (
 id uuid primary key default gen_random_uuid(), booking_id uuid references public.bookings(id), hall_account_id uuid references public.hall_accounts(id),
 stay_payment_id uuid references public.stay_payments(id), room_payment_id uuid references public.payment_submissions(id),
 hall_payment_id uuid references public.hall_account_payments(id), amount numeric(12,2) not null check(amount>0),
 reason text not null check(length(trim(reason)) between 1 and 200), created_by uuid not null references public.profiles(id), created_at timestamptz not null default now(),
 check ((booking_id is null) <> (hall_account_id is null)),
 check (num_nonnulls(stay_payment_id,room_payment_id,hall_payment_id)=1)
);
create table public.wardheere_deposit_deductions (
 id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.bookings(id),
 kind text not null check(kind in ('charge','apply')), amount numeric(12,2) not null check(amount>0),
 reason text not null check(length(trim(reason)) between 1 and 200), created_by uuid not null references public.profiles(id), created_at timestamptz not null default now()
);
create table public.wardheere_hall_audit (
 id uuid primary key default gen_random_uuid(), reservation_id uuid not null references public.hall_reservations(id),
 action text not null check(action in ('cancel','edit')), reason text not null check(length(trim(reason)) between 1 and 200),
 before_record jsonb not null, created_by uuid not null references public.profiles(id), created_at timestamptz not null default now()
);
alter table public.hall_accounts enable row level security;
alter table public.hall_account_payments enable row level security;
alter table public.wardheere_payment_reversals enable row level security;
alter table public.wardheere_deposit_deductions enable row level security;
alter table public.wardheere_hall_audit enable row level security;
revoke all on public.hall_accounts,public.hall_account_payments,public.wardheere_payment_reversals,public.wardheere_deposit_deductions,public.wardheere_hall_audit from public,anon,authenticated;

-- Existing public RPCs remain callable directly, so enforce active staff there too.
do $$
declare def text; patched text; target regprocedure;
begin
 foreach target in array array['public.wardheere_hall_booking(uuid,smallint,text,timestamp with time zone,timestamp with time zone,boolean,numeric)'::regprocedure,
                               'public.wardheere_entry(uuid,text,numeric,text)'::regprocedure,
                               'public.wardheere_checkout(uuid)'::regprocedure] loop
  select pg_get_functiondef(target) into def;
  patched:=replace(def, 'public.auth_role() not in (''admin'',''receptionist'') then', 'public.auth_role() not in (''admin'',''receptionist'') or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in (''admin'',''receptionist'')) then');
  if patched=def then raise exception 'Unexpected staff RPC definition: %', target; end if;
  execute patched;
 end loop;
 select pg_get_functiondef('public.wardheere_update_settings(text,numeric,text,text)'::regprocedure) into def;
 patched:=replace(def, 'public.auth_role() is distinct from ''admin'' then', 'public.auth_role() is distinct from ''admin'' or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role=''admin'') then');
 if patched=def then raise exception 'Unexpected settings RPC definition'; end if;
 execute patched;
end $$;

-- Wrap the original bill so existing entries remain untouched and new adjustments are explicit.
alter function public.wardheere_bill(uuid) rename to wardheere_bill_base;
revoke all on function public.wardheere_bill_base(uuid) from public,anon,authenticated;
create function public.wardheere_bill(p_booking uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare b jsonb; deducted numeric; damage numeric; reversed numeric; items jsonb; payments jsonb; halls jsonb; entitlements jsonb;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','receptionist')) then raise exception 'Staff access required'; end if;
 b:=public.wardheere_bill_base(p_booking);
 select coalesce(sum(amount),0),coalesce(sum(amount) filter(where kind='charge'),0) into deducted,damage from public.wardheere_deposit_deductions where booking_id=p_booking;
 select coalesce(sum(amount),0) into reversed from public.wardheere_payment_reversals where booking_id=p_booking;
 items:=(b->'items') || (select coalesce(jsonb_agg(jsonb_build_object('category','deposit deduction','description',reason,'amount',amount) order by created_at),'[]'::jsonb) from public.wardheere_deposit_deductions where booking_id=p_booking and kind='charge');
 select coalesce(jsonb_agg(x.item order by x.created_at),'[]'::jsonb) into payments from (
  select jsonb_build_object('id',p.id,'source','room','description','Approved room payment','amount',p.amount) item,p.created_at from public.payment_submissions p where p.booking_id=p_booking and p.status='approved'
  union all select jsonb_build_object('id',p.id,'source','stay','description',coalesce(nullif(p.note,''),'Staff payment'),'amount',p.amount),p.created_at from public.stay_payments p where p.booking_id=p_booking
  union all select jsonb_build_object('description','Payment reversal: '||r.reason,'amount',-r.amount),r.created_at from public.wardheere_payment_reversals r where r.booking_id=p_booking
  union all select jsonb_build_object('description','Deposit applied: '||d.reason,'amount',d.amount),d.created_at from public.wardheere_deposit_deductions d where d.booking_id=p_booking
 ) x;
 select coalesce(jsonb_agg(jsonb_build_object('id',h.id,'series_id',h.series_id,'hall',h.hall,'event_type',h.event_type,'starts_at',h.starts_at,'ends_at',h.ends_at,'amount',h.amount) order by h.starts_at),'[]'::jsonb) into halls from public.hall_reservations h where h.booking_id=p_booking and not h.cancelled;
 select coalesce(jsonb_agg(to_jsonb(e)),'[]'::jsonb) into entitlements from public.hospitality_entitlements e where e.booking_id=p_booking and e.revoked_at is null;
 return b || jsonb_build_object('items',items,'payments',payments,'halls',halls,'entitlements',entitlements,'total',(b->>'total')::numeric+damage,'paid',(b->>'paid')::numeric+deducted-reversed,'balance',(b->>'balance')::numeric+damage-deducted+reversed,'deposit_deducted',deducted,'deposit_held',(b->>'deposit_held')::numeric-deducted);
end $$;

create function public.wardheere_create_hall_account(p_name text,p_phone text) returns uuid language plpgsql security definer set search_path='' as $$
declare result uuid;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','receptionist')) then raise exception 'Staff access required'; end if;
 if length(trim(coalesce(p_name,''))) not between 2 and 120 or length(coalesce(p_phone,''))>30 then raise exception 'Invalid customer details'; end if;
 insert into public.hall_accounts(customer_name,phone,created_by) values(trim(p_name),trim(coalesce(p_phone,'')),auth.uid()) returning id into result;
 return result;
end $$;
create function public.wardheere_hall_accounts() returns jsonb language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','receptionist')) then raise exception 'Staff access required'; end if;
 return (select coalesce(jsonb_agg(to_jsonb(a) order by a.created_at desc),'[]'::jsonb) from (select id,reference,customer_name,phone,created_at from public.hall_accounts order by created_at desc limit 100) a);
end $$;
create function public.wardheere_hall_bill(p_account uuid) returns jsonb language plpgsql security definer set search_path='' as $$
declare a public.hall_accounts; total numeric; paid numeric; reversed numeric; halls jsonb; payments jsonb;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','receptionist')) then raise exception 'Staff access required'; end if;
 select * into a from public.hall_accounts where id=p_account;
 if not found then raise exception 'Hall account unavailable'; end if;
 select coalesce(sum(amount),0),coalesce(jsonb_agg(jsonb_build_object('id',id,'series_id',series_id,'hall',hall,'event_type',event_type,'starts_at',starts_at,'ends_at',ends_at,'amount',amount) order by starts_at),'[]'::jsonb) into total,halls from public.hall_reservations where hall_account_id=p_account and not cancelled;
 select coalesce(sum(amount),0) into paid from public.hall_account_payments where hall_account_id=p_account;
 select coalesce(sum(amount),0) into reversed from public.wardheere_payment_reversals where hall_account_id=p_account;
 select coalesce(jsonb_agg(x.item order by x.created_at),'[]'::jsonb) into payments from (
  select jsonb_build_object('id',p.id,'source','hall','description',coalesce(nullif(p.note,''),'Hall payment'),'amount',p.amount) item,p.created_at from public.hall_account_payments p where p.hall_account_id=p_account
  union all select jsonb_build_object('description','Payment reversal: '||r.reason,'amount',-r.amount),r.created_at from public.wardheere_payment_reversals r where r.hall_account_id=p_account
 ) x;
 return jsonb_build_object('id',a.id,'reference',a.reference,'customer_name',a.customer_name,'phone',a.phone,'total',total,'paid',paid-reversed,'balance',total-paid+reversed,'halls',halls,'payments',payments,'currency',(select currency from public.wardheere_settings where id=1),'entitlements',(select coalesce(jsonb_agg(to_jsonb(e)),'[]'::jsonb) from public.hospitality_entitlements e where e.hall_account_id=p_account and e.revoked_at is null));
end $$;

create function public.wardheere_hall_only_booking(p_account uuid,p_hall smallint,p_event text,p_start timestamptz,p_end timestamptz,p_monthly boolean,p_amount numeric) returns void language plpgsql security definer set search_path='' as $$
declare series uuid; day_offset integer; days integer; start_local timestamp; end_local timestamp; month_day date; benefit text;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','receptionist')) then raise exception 'Staff access required'; end if;
 if p_hall not in (1,2) or p_event not in ('seminar','party','wedding','graduation') or p_start is null or p_end is null or p_end<=p_start or p_amount is null or p_amount<0 or p_amount>10000000 then raise exception 'Invalid hall booking'; end if;
 perform 1 from public.hall_accounts where id=p_account for update;
 if not found then raise exception 'Hall account unavailable'; end if;
 if coalesce(p_monthly,false) then
  if p_event<>'seminar' then raise exception 'Monthly hospitality requires a daily seminar'; end if;
  start_local:=p_start at time zone 'Africa/Mogadishu'; end_local:=p_end at time zone 'Africa/Mogadishu'; month_day:=date_trunc('month',start_local)::date;
  if start_local::date<>month_day or end_local::date<>month_day then raise exception 'Monthly series must start on the first day and end on the same day'; end if;
  days:=(month_day+interval '1 month')::date-month_day; series:=gen_random_uuid();
  for day_offset in 0..days-1 loop
   insert into public.hall_reservations(hall_account_id,hall,event_type,starts_at,ends_at,series_id,amount,created_by)
   values(p_account,p_hall,p_event,(start_local+day_offset*interval '1 day') at time zone 'Africa/Mogadishu',(end_local+day_offset*interval '1 day') at time zone 'Africa/Mogadishu',series,case when day_offset=0 then p_amount else 0 end,auth.uid());
  end loop;
  select hospitality_description into benefit from public.wardheere_settings where id=1;
  insert into public.hospitality_entitlements(hall_account_id,series_id,month_start,description) values(p_account,series,month_day,benefit);
 else
  insert into public.hall_reservations(hall_account_id,hall,event_type,starts_at,ends_at,amount,created_by) values(p_account,p_hall,p_event,p_start,p_end,p_amount,auth.uid());
 end if;
end $$;

create function public.wardheere_hall_payment(p_account uuid,p_amount numeric,p_note text) returns void language plpgsql security definer set search_path='' as $$
declare bill jsonb;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','receptionist')) then raise exception 'Staff access required'; end if;
 if p_amount is null or p_amount<=0 or p_amount>10000000 or length(coalesce(p_note,''))>200 then raise exception 'Invalid payment'; end if;
 perform 1 from public.hall_accounts where id=p_account for update;
 if not found then raise exception 'Hall account unavailable'; end if;
 bill:=public.wardheere_hall_bill(p_account);
 if p_amount>(bill->>'balance')::numeric then raise exception 'Payment exceeds balance'; end if;
 insert into public.hall_account_payments(hall_account_id,amount,note,created_by) values(p_account,p_amount,coalesce(p_note,''),auth.uid());
end $$;

-- A reversal records money returned or a corrected payment, without deleting the original.
create function public.wardheere_reverse_payment(p_owner uuid,p_source text,p_payment uuid,p_amount numeric,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare original numeric; reversed numeric;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','receptionist')) then raise exception 'Staff access required'; end if;
 if p_amount is null or p_amount<=0 or p_amount>10000000 or p_amount<>round(p_amount,2) or length(trim(coalesce(p_reason,''))) not between 1 and 200 then raise exception 'Invalid reversal'; end if;
 if p_source in ('room','stay') then
  perform 1 from public.bookings where id=p_owner for update; if not found then raise exception 'Booking unavailable'; end if;
  if p_source='room' then
   select amount into original from public.payment_submissions where id=p_payment and booking_id=p_owner and status='approved' for update;
   select coalesce(sum(amount),0) into reversed from public.wardheere_payment_reversals where room_payment_id=p_payment;
  else
   select amount into original from public.stay_payments where id=p_payment and booking_id=p_owner for update;
   select coalesce(sum(amount),0) into reversed from public.wardheere_payment_reversals where stay_payment_id=p_payment;
  end if;
 elsif p_source='hall' then
  perform 1 from public.hall_accounts where id=p_owner for update; if not found then raise exception 'Hall account unavailable'; end if;
  select amount into original from public.hall_account_payments where id=p_payment and hall_account_id=p_owner for update;
  select coalesce(sum(amount),0) into reversed from public.wardheere_payment_reversals where hall_payment_id=p_payment;
 else raise exception 'Invalid payment source'; end if;
 if original is null or p_amount>original-reversed then raise exception 'Reversal exceeds the unreversed payment'; end if;
 insert into public.wardheere_payment_reversals(booking_id,hall_account_id,stay_payment_id,room_payment_id,hall_payment_id,amount,reason,created_by)
 values(case when p_source in ('room','stay') then p_owner end,case when p_source='hall' then p_owner end,case when p_source='stay' then p_payment end,case when p_source='room' then p_payment end,case when p_source='hall' then p_payment end,p_amount,trim(p_reason),auth.uid());
end $$;

-- A deduction can settle a new damage charge or be applied to an existing balance.
create function public.wardheere_deduct_deposit(p_booking uuid,p_kind text,p_amount numeric,p_reason text) returns void language plpgsql security definer set search_path='' as $$
declare bill jsonb;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','receptionist')) then raise exception 'Staff access required'; end if;
 if p_kind not in ('charge','apply') or p_amount is null or p_amount<=0 or p_amount>10000000 or p_amount<>round(p_amount,2) or length(trim(coalesce(p_reason,''))) not between 1 and 200 then raise exception 'Invalid deduction'; end if;
 perform 1 from public.bookings where id=p_booking and status='checked_in' for update;
 if not found then raise exception 'A checked-in booking is required'; end if;
 bill:=public.wardheere_bill(p_booking);
 if p_amount>(bill->>'deposit_held')::numeric then raise exception 'Deduction exceeds deposit held'; end if;
 if p_kind='apply' and p_amount>greatest((bill->>'balance')::numeric,0) then raise exception 'Deduction exceeds outstanding balance'; end if;
 insert into public.wardheere_deposit_deductions(booking_id,kind,amount,reason,created_by) values(p_booking,p_kind,p_amount,trim(p_reason),auth.uid());
end $$;

-- A series is edited or cancelled atomically as a whole. Past versions remain in the audit log.
create function public.wardheere_change_hall(p_owner uuid,p_reservation uuid,p_action text,p_reason text,p_hall smallint default null,p_event text default null,p_start timestamptz default null,p_end timestamptz default null,p_amount numeric default null) returns void language plpgsql security definer set search_path='' as $$
declare h public.hall_reservations; is_series boolean;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') or not exists (select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','receptionist')) then raise exception 'Staff access required'; end if;
 if p_action not in ('edit','cancel') or length(trim(coalesce(p_reason,''))) not between 1 and 200 then raise exception 'A reason is required'; end if;
 select * into h from public.hall_reservations where id=p_reservation and not cancelled;
 if not found or coalesce(h.booking_id,h.hall_account_id) is distinct from p_owner then raise exception 'Reservation unavailable'; end if;
 if h.booking_id is not null then
  perform 1 from public.bookings where id=p_owner and status in ('confirmed','checked_in') for update;
 else
  perform 1 from public.hall_accounts where id=p_owner for update;
 end if;
 if not found then raise exception 'Account unavailable'; end if;
 select * into h from public.hall_reservations where id=p_reservation and not cancelled for update;
 if not found or coalesce(h.booking_id,h.hall_account_id) is distinct from p_owner then raise exception 'Reservation changed'; end if;
 is_series:=h.series_id is not null;
 if p_action='edit' and (p_hall not in (1,2) or p_event not in ('seminar','party','wedding','graduation') or p_start is null or p_end is null or p_end<=p_start or p_amount is null or p_amount<0 or p_amount>10000000) then raise exception 'Invalid reservation'; end if;
 insert into public.wardheere_hall_audit(reservation_id,action,reason,before_record,created_by)
 select id,p_action,trim(p_reason),to_jsonb(r),auth.uid() from public.hall_reservations r
 where not cancelled and (r.id=h.id or (is_series and r.series_id=h.series_id));
 update public.hall_reservations r set cancelled=true where not cancelled and (r.id=h.id or (is_series and r.series_id=h.series_id));
 if is_series then update public.hospitality_entitlements set revoked_at=now() where series_id=h.series_id and revoked_at is null; end if;
 if p_action='edit' then
  if h.booking_id is not null then
   perform public.wardheere_hall_booking(p_owner,p_hall,p_event,p_start,p_end,is_series,p_amount);
  else
   perform public.wardheere_hall_only_booking(p_owner,p_hall,p_event,p_start,p_end,is_series,p_amount);
  end if;
 end if;
end $$;

revoke all on function public.wardheere_bill(uuid),public.wardheere_create_hall_account(text,text),public.wardheere_hall_accounts(),public.wardheere_hall_bill(uuid),public.wardheere_hall_only_booking(uuid,smallint,text,timestamptz,timestamptz,boolean,numeric),public.wardheere_hall_payment(uuid,numeric,text),public.wardheere_reverse_payment(uuid,text,uuid,numeric,text),public.wardheere_deduct_deposit(uuid,text,numeric,text),public.wardheere_change_hall(uuid,uuid,text,text,smallint,text,timestamptz,timestamptz,numeric) from public,anon,authenticated;
grant execute on function public.wardheere_bill(uuid),public.wardheere_create_hall_account(text,text),public.wardheere_hall_accounts(),public.wardheere_hall_bill(uuid),public.wardheere_hall_only_booking(uuid,smallint,text,timestamptz,timestamptz,boolean,numeric),public.wardheere_hall_payment(uuid,numeric,text),public.wardheere_reverse_payment(uuid,text,uuid,numeric,text),public.wardheere_deduct_deposit(uuid,text,numeric,text),public.wardheere_change_hall(uuid,uuid,text,text,smallint,text,timestamptz,timestamptz,numeric) to authenticated;
commit;
