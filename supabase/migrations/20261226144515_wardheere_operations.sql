-- Review and test on an isolated copy before applying. No existing data is changed.
begin;
create extension if not exists btree_gist;

-- Retain legacy types and bookings. An administrator assigns real inventory and prices.
alter table public.room_types drop constraint if exists room_types_booking_code_check;
alter table public.room_types add constraint room_types_booking_code_check check (booking_code in ('ocean','garden','family','single','double','vip'));
alter table public.room_types add constraint wardheere_vip_capacity check (booking_code is distinct from 'vip' or capacity=2) not valid;
do $$
declare definition text;
begin
 select pg_get_functiondef(p.oid) into definition from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='public' and p.proname='create_checkout_booking';
 if definition is null or position('''any'',''ocean'',''garden'',''family''' in definition)=0 or position('p_room_type=''any'' or t.booking_code=p_room_type' in definition)=0 then raise exception 'Unexpected checkout function; review migration'; end if;
 definition:=replace(definition,'''any'',''ocean'',''garden'',''family''','''any'',''single'',''double'',''vip''');
 definition:=replace(definition,'p_room_type=''any'' or t.booking_code=p_room_type','t.booking_code in (''single'',''double'',''vip'') and (p_room_type=''any'' or t.booking_code=p_room_type)');
 execute definition;
end $$;
create function public.wardheere_departure_time() returns trigger language plpgsql set search_path='' as $$
begin
 if tg_op='INSERT' then new.departure_time:=time '11:00';
 elsif new.departure_time is distinct from old.departure_time and new.departure_time is distinct from time '11:00' then raise exception 'Checkout time is 11:00'; end if;
 return new;
end $$;
create trigger wardheere_departure before insert or update of departure_time on public.bookings for each row execute function public.wardheere_departure_time();

create table public.wardheere_settings (
 id integer primary key default 1 check (id=1), currency text,
 deposit_required numeric(12,2) not null default 100 check (deposit_required >= 0),
 deposit_refund_conditions text not null default '', hospitality_description text not null default ''
);
insert into public.wardheere_settings(id) values (1);
create table public.hall_reservations (
 id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.bookings(id),
 hall smallint not null check (hall in (1,2)), event_type text not null check (event_type in ('seminar','party','wedding','graduation')),
 starts_at timestamptz not null, ends_at timestamptz not null, series_id uuid,
 amount numeric(12,2) not null check (amount >= 0), cancelled boolean not null default false,
 created_at timestamptz not null default now(), created_by uuid not null references public.profiles(id),
 check (ends_at > starts_at),
 exclude using gist (hall with =, tstzrange(starts_at,ends_at,'[)') with &&) where (not cancelled)
);
create table public.hospitality_entitlements (
 id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.bookings(id),
 series_id uuid not null unique, month_start date not null, description text not null default '', created_at timestamptz not null default now()
);
create table public.stay_charges (
 id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.bookings(id),
 category text not null check (category in ('laundry','other')), description text not null check(length(trim(description)) between 1 and 200),
 amount numeric(12,2) not null check(amount > 0), created_at timestamptz not null default now(), created_by uuid not null references public.profiles(id)
);
create table public.stay_payments (
 id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.bookings(id),
 amount numeric(12,2) not null check(amount > 0), note text not null default '', created_at timestamptz not null default now(), created_by uuid not null references public.profiles(id)
);
create table public.deposit_transactions (
 id uuid primary key default gen_random_uuid(), booking_id uuid not null references public.bookings(id),
 kind text not null check(kind in ('collection','refund')), amount numeric(12,2) not null check(amount > 0),
 note text not null default '', created_at timestamptz not null default now(), created_by uuid not null references public.profiles(id)
);
create index on public.hall_reservations(booking_id);
create index on public.stay_charges(booking_id);
create index on public.stay_payments(booking_id);
create index on public.deposit_transactions(booking_id);

-- Access is through staff-only functions. Tables are not directly writable by clients.
alter table public.wardheere_settings enable row level security;
alter table public.hall_reservations enable row level security;
alter table public.hospitality_entitlements enable row level security;
alter table public.stay_charges enable row level security;
alter table public.stay_payments enable row level security;
alter table public.deposit_transactions enable row level security;
revoke all on public.wardheere_settings, public.hall_reservations, public.hospitality_entitlements, public.stay_charges, public.stay_payments, public.deposit_transactions from public, anon, authenticated;

create function public.wardheere_bill(p_booking uuid) returns jsonb
language plpgsql security definer set search_path='' as $$
declare b public.bookings; charges jsonb; paid numeric; deposited numeric; refunded numeric; total numeric;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') then raise exception 'Staff access required'; end if;
 select * into b from public.bookings where id=p_booking;
 if not found then raise exception 'Booking unavailable'; end if;
 select coalesce(jsonb_agg(x.item order by x.sort), '[]'::jsonb),coalesce(sum(x.amount),0) into charges,total from (
  select jsonb_build_object('category','room','description','Room stay','amount',b.total_amount) item,b.total_amount amount, 0 sort
  union all select jsonb_build_object('category','food','description',f.item_name || ' × ' || f.quantity,'amount',f.unit_price*f.quantity),f.unit_price*f.quantity,1 from public.food_orders f where f.booking_id=p_booking and f.status<>'cancelled'
  union all select jsonb_build_object('category',s.category,'description',s.description,'amount',s.amount),s.amount,2 from public.stay_charges s where s.booking_id=p_booking
  union all select jsonb_build_object('category','hall','description','Hall '||h.hall||' - '||h.event_type,'amount',h.amount),h.amount,3 from public.hall_reservations h where h.booking_id=p_booking and not h.cancelled
 ) x;
 select coalesce(sum(amount),0) into paid from public.payment_submissions where booking_id=p_booking and status='approved';
 paid:=paid+(select coalesce(sum(amount),0) from public.stay_payments where booking_id=p_booking);
 select coalesce(sum(amount) filter(where kind='collection'),0),coalesce(sum(amount) filter(where kind='refund'),0) into deposited,refunded from public.deposit_transactions where booking_id=p_booking;
 return jsonb_build_object('booking_id',b.id,'reference',b.reference,'status',b.status,'items',charges,'total',total,'paid',paid,'balance',total-paid,'deposit_collected',deposited,'deposit_refunded',refunded,'deposit_held',deposited-refunded,'settings',(select to_jsonb(s) from public.wardheere_settings s where id=1),'entitlements',(select coalesce(jsonb_agg(to_jsonb(e)),'[]'::jsonb) from public.hospitality_entitlements e where e.booking_id=p_booking),'halls',(select coalesce(jsonb_agg(jsonb_build_object('hall',h.hall,'event_type',h.event_type,'starts_at',h.starts_at,'ends_at',h.ends_at) order by h.starts_at),'[]'::jsonb) from public.hall_reservations h where h.booking_id=p_booking and not h.cancelled),'payments',(select coalesce(jsonb_agg(x.item order by x.created_at),'[]'::jsonb) from (select jsonb_build_object('description','Approved room payment','amount',p.amount) item,p.created_at from public.payment_submissions p where p.booking_id=p_booking and p.status='approved' union all select jsonb_build_object('description',coalesce(nullif(p.note,''),'Staff payment'),'amount',p.amount),p.created_at from public.stay_payments p where p.booking_id=p_booking) x));
end $$;

create function public.wardheere_entry(p_booking uuid,p_kind text,p_amount numeric,p_description text default '') returns void
language plpgsql security definer set search_path='' as $$
declare bill jsonb; held numeric; required numeric;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') then raise exception 'Staff access required'; end if;
 if p_amount is null or p_amount <= 0 or p_amount > 10000000 or length(coalesce(p_description,'')) > 200 then raise exception 'Invalid amount or description'; end if;
 perform 1 from public.bookings where id=p_booking and (status='checked_in' or (status='confirmed' and p_kind='collection')) for update;
 if not found then raise exception 'An eligible booking is required'; end if;
 bill:=public.wardheere_bill(p_booking); held:=(bill->>'deposit_held')::numeric;
 if p_kind in ('laundry','other') then
  if length(trim(coalesce(p_description,'')))=0 then raise exception 'Description required'; end if;
  insert into public.stay_charges(booking_id,category,description,amount,created_by) values(p_booking,p_kind,trim(p_description),p_amount,auth.uid());
 elsif p_kind='payment' then
  if p_amount>(bill->>'balance')::numeric then raise exception 'Payment exceeds outstanding balance'; end if;
  insert into public.stay_payments(booking_id,amount,note,created_by) values(p_booking,p_amount,coalesce(p_description,''),auth.uid());
 elsif p_kind in ('collection','refund') then
  select deposit_required into required from public.wardheere_settings where id=1;
  if p_kind='refund' and p_amount>held then raise exception 'Refund exceeds deposit held'; end if;
  if p_kind='collection' and held+p_amount>required then raise exception 'Collection exceeds required deposit'; end if;
  insert into public.deposit_transactions(booking_id,kind,amount,note,created_by) values(p_booking,p_kind,p_amount,coalesce(p_description,''),auth.uid());
 else raise exception 'Unknown entry'; end if;
end $$;

create function public.wardheere_update_settings(p_currency text,p_deposit numeric,p_refund text,p_hospitality text) returns void
language plpgsql security definer set search_path='' as $$
begin
 if auth.uid() is null or public.auth_role() is distinct from 'admin' then raise exception 'Administrator access required'; end if;
 if p_deposit is null or p_deposit<0 or p_deposit>10000000 or length(coalesce(p_currency,''))>20 or length(coalesce(p_refund,''))>1000 or length(coalesce(p_hospitality,''))>1000 then raise exception 'Invalid settings'; end if;
 update public.wardheere_settings set currency=nullif(trim(p_currency),''),deposit_required=p_deposit,deposit_refund_conditions=coalesce(p_refund,''),hospitality_description=coalesce(p_hospitality,'') where id=1;
end $$;

-- Protect every status transition, including calls that bypass the UI.
create function public.wardheere_guard_booking() returns trigger language plpgsql security definer set search_path='' as $$
declare bill jsonb; required numeric;
begin
 if new.status is distinct from old.status and new.status in ('checked_in','checked_out') then
  bill:=public.wardheere_bill(new.id);
  if new.status='checked_in' then
   select deposit_required into required from public.wardheere_settings where id=1;
   if (bill->>'deposit_held')::numeric < required then raise exception 'Collect the required deposit before check-in'; end if;
  else
   if (bill->>'balance')::numeric <> 0 or (bill->>'deposit_held')::numeric <> 0 then raise exception 'Settle the bill and refund the deposit before checkout'; end if;
  end if;
 end if;
 return new;
end $$;
create trigger wardheere_booking_guard before update of status on public.bookings for each row execute function public.wardheere_guard_booking();

-- Serialize restaurant changes with checkout and prevent new charges after departure.
create function public.wardheere_guard_food() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.booking_id is not null then
  perform 1 from public.bookings where id=new.booking_id and status='checked_in' for update;
  if not found then raise exception 'Booking is not checked in'; end if;
 end if;
 return new;
end $$;
create trigger wardheere_food_guard before insert or update on public.food_orders for each row execute function public.wardheere_guard_food();

create function public.wardheere_hall_booking(p_booking uuid,p_hall smallint,p_event text,p_start timestamptz,p_end timestamptz,p_monthly boolean,p_amount numeric) returns void
language plpgsql security definer set search_path='' as $$
declare series uuid; day_offset integer; days integer; start_local timestamp; end_local timestamp; month_day date; benefit text;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') then raise exception 'Staff access required'; end if;
 if p_hall not in (1,2) or p_event not in ('seminar','party','wedding','graduation') or p_start is null or p_end is null or p_end<=p_start or p_amount is null or p_amount<0 or p_amount>10000000 then raise exception 'Invalid hall booking'; end if;
 perform 1 from public.bookings where id=p_booking and status in ('confirmed','checked_in') for update;
 if not found then raise exception 'Booking unavailable'; end if;
 if coalesce(p_monthly,false) then
  if p_event<>'seminar' then raise exception 'Monthly hospitality requires a daily seminar'; end if;
  start_local:=p_start at time zone 'Africa/Mogadishu'; end_local:=p_end at time zone 'Africa/Mogadishu'; month_day:=date_trunc('month',start_local)::date;
  if start_local::date<>month_day or end_local::date<>month_day then raise exception 'Monthly series must start on the first day and end on the same day'; end if;
  days:=(month_day+interval '1 month')::date-month_day; series:=gen_random_uuid();
  for day_offset in 0..days-1 loop
   insert into public.hall_reservations(booking_id,hall,event_type,starts_at,ends_at,series_id,amount,created_by)
   values(p_booking,p_hall,p_event,(start_local+day_offset*interval '1 day') at time zone 'Africa/Mogadishu',(end_local+day_offset*interval '1 day') at time zone 'Africa/Mogadishu',series,case when day_offset=0 then p_amount else 0 end,auth.uid());
  end loop;
  select hospitality_description into benefit from public.wardheere_settings where id=1;
  insert into public.hospitality_entitlements(booking_id,series_id,month_start,description) values(p_booking,series,month_day,benefit);
 else
  insert into public.hall_reservations(booking_id,hall,event_type,starts_at,ends_at,amount,created_by) values(p_booking,p_hall,p_event,p_start,p_end,p_amount,auth.uid());
 end if;
end $$;

create function public.wardheere_checkout(p_booking uuid) returns void
language plpgsql security definer set search_path='' as $$
declare bill jsonb;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') then raise exception 'Staff access required'; end if;
 perform 1 from public.bookings where id=p_booking and status='checked_in' for update;
 if not found then raise exception 'Booking unavailable'; end if;
 bill:=public.wardheere_bill(p_booking);
 if (bill->>'balance')::numeric <> 0 then raise exception 'Settle outstanding balance before checkout'; end if;
 if (bill->>'deposit_held')::numeric <> 0 then raise exception 'Refund the held deposit before checkout'; end if;
 update public.bookings set status='checked_out' where id=p_booking;
end $$;
revoke all on function public.wardheere_bill(uuid),public.wardheere_entry(uuid,text,numeric,text),public.wardheere_hall_booking(uuid,smallint,text,timestamptz,timestamptz,boolean,numeric),public.wardheere_checkout(uuid) from public,anon;
grant execute on function public.wardheere_bill(uuid),public.wardheere_entry(uuid,text,numeric,text),public.wardheere_hall_booking(uuid,smallint,text,timestamptz,timestamptz,boolean,numeric),public.wardheere_checkout(uuid) to authenticated;
revoke all on function public.wardheere_update_settings(text,numeric,text,text),public.wardheere_guard_booking(),public.wardheere_guard_food() from public,anon,authenticated;
grant execute on function public.wardheere_update_settings(text,numeric,text,text) to authenticated;
commit;
