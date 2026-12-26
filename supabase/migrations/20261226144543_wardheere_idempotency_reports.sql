begin;
-- The request row and the financial mutation commit in the same transaction.
create table public.wardheere_action_requests (
 request_id uuid primary key,
 actor_id uuid not null references public.profiles(id),
 operation text not null,
 arguments jsonb not null,
 result jsonb not null default '{}'::jsonb,
 created_at timestamptz not null default now()
);
alter table public.wardheere_action_requests enable row level security;
revoke all on public.wardheere_action_requests from public,anon,authenticated;

create function public.wardheere_execute_once(p_request uuid,p_operation text,p_arguments jsonb) returns jsonb
language plpgsql security definer set search_path='' as $$
declare previous public.wardheere_action_requests; v_result jsonb:='{"saved":true}'::jsonb; new_id uuid;
begin
 if auth.uid() is null or public.auth_role() is null or public.auth_role() not in ('admin','receptionist') or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role in ('admin','receptionist')) then raise exception 'Staff access required' using errcode='42501'; end if;
 if p_request is null or p_operation is null or p_arguments is null or jsonb_typeof(p_arguments)<>'object' or octet_length(p_arguments::text)>10000 then raise exception 'Invalid request' using errcode='22023'; end if;
 insert into public.wardheere_action_requests(request_id,actor_id,operation,arguments) values(p_request,auth.uid(),p_operation,p_arguments) on conflict(request_id) do nothing;
 if not found then
  select * into previous from public.wardheere_action_requests where request_id=p_request;
  if previous.actor_id is distinct from auth.uid() or previous.operation is distinct from p_operation or previous.arguments is distinct from p_arguments then raise exception 'Request key already used for another action' using errcode='23505'; end if;
  return previous.result;
 end if;
 case p_operation
  when 'create_hall_account' then
   new_id:=public.wardheere_create_hall_account(p_arguments->>'name',p_arguments->>'phone'); v_result:=jsonb_build_object('saved',true,'id',new_id);
  when 'folio_entry' then perform public.wardheere_entry((p_arguments->>'owner')::uuid,p_arguments->>'kind',(p_arguments->>'amount')::numeric,p_arguments->>'description');
  when 'reverse' then perform public.wardheere_reverse_payment((p_arguments->>'owner')::uuid,p_arguments->>'source',(p_arguments->>'payment')::uuid,(p_arguments->>'amount')::numeric,p_arguments->>'reason');
  when 'deduct' then perform public.wardheere_deduct_deposit((p_arguments->>'owner')::uuid,p_arguments->>'kind',(p_arguments->>'amount')::numeric,p_arguments->>'reason');
  when 'hall_change' then perform public.wardheere_change_hall((p_arguments->>'owner')::uuid,(p_arguments->>'reservation')::uuid,p_arguments->>'change',p_arguments->>'reason',(p_arguments->>'hall')::smallint,p_arguments->>'event',(p_arguments->>'start')::timestamptz,(p_arguments->>'end')::timestamptz,(p_arguments->>'amount')::numeric);
  when 'room_hall' then perform public.wardheere_hall_booking((p_arguments->>'owner')::uuid,(p_arguments->>'hall')::smallint,p_arguments->>'event',(p_arguments->>'start')::timestamptz,(p_arguments->>'end')::timestamptz,(p_arguments->>'monthly')::boolean,(p_arguments->>'amount')::numeric);
  when 'hall_only' then perform public.wardheere_hall_only_booking((p_arguments->>'owner')::uuid,(p_arguments->>'hall')::smallint,p_arguments->>'event',(p_arguments->>'start')::timestamptz,(p_arguments->>'end')::timestamptz,(p_arguments->>'monthly')::boolean,(p_arguments->>'amount')::numeric);
  when 'hall_payment' then perform public.wardheere_hall_payment((p_arguments->>'owner')::uuid,(p_arguments->>'amount')::numeric,p_arguments->>'note');
  when 'settings' then perform public.wardheere_update_settings(p_arguments->>'currency',(p_arguments->>'deposit')::numeric,p_arguments->>'refund',p_arguments->>'hospitality');
  when 'checkout' then perform public.wardheere_checkout((p_arguments->>'owner')::uuid);
  else raise exception 'Unknown operation' using errcode='22023';
 end case;
 update public.wardheere_action_requests set result=v_result where request_id=p_request;
 return v_result;
end $$;
revoke all on function public.wardheere_execute_once(uuid,text,jsonb) from public,anon,authenticated;
grant execute on function public.wardheere_execute_once(uuid,text,jsonb) to authenticated;
-- Prevent clients from bypassing the request key by invoking the underlying mutation RPCs.
revoke execute on function public.wardheere_create_hall_account(text,text),public.wardheere_entry(uuid,text,numeric,text),public.wardheere_reverse_payment(uuid,text,uuid,numeric,text),public.wardheere_deduct_deposit(uuid,text,numeric,text),public.wardheere_change_hall(uuid,uuid,text,text,smallint,text,timestamptz,timestamptz,numeric),public.wardheere_hall_booking(uuid,smallint,text,timestamptz,timestamptz,boolean,numeric),public.wardheere_hall_only_booking(uuid,smallint,text,timestamptz,timestamptz,boolean,numeric),public.wardheere_hall_payment(uuid,numeric,text),public.wardheere_update_settings(text,numeric,text,text),public.wardheere_checkout(uuid) from public,anon,authenticated;

-- Period [start, end), using the existing hotel timezone. Hall changes are recorded
-- as gross reservation entries and separate cancellation/edit adjustments.
create function public.wardheere_management_report(p_start date,p_end date) returns jsonb
language plpgsql security definer set search_path='' as $$
declare base jsonb; t_start timestamptz; t_end timestamptz; gross numeric; cancelled numeric; approved numeric; stay_paid numeric; hall_paid numeric; reversals numeric;
begin
 if auth.uid() is null or public.auth_role() is distinct from 'admin' or not exists(select 1 from public.profiles p where p.id=auth.uid() and p.is_active and p.role='admin') then raise exception 'Administrator access required' using errcode='42501'; end if;
 if p_start is null or p_end is null or p_end<=p_start then raise exception 'Invalid dates' using errcode='22023'; end if;
 t_start:=p_start::timestamp at time zone 'Africa/Mogadishu'; t_end:=p_end::timestamp at time zone 'Africa/Mogadishu';
 base:=public.hotel_management_report(p_start,p_end);
 select coalesce(sum(amount),0) into gross from public.hall_reservations where created_at>=t_start and created_at<t_end;
 select coalesce(sum((before_record->>'amount')::numeric),0) into cancelled from public.wardheere_hall_audit where created_at>=t_start and created_at<t_end;
 select coalesce(sum(amount),0) into approved from public.payment_submissions where status='approved' and reviewed_at>=t_start and reviewed_at<t_end;
 select coalesce(sum(amount),0) into stay_paid from public.stay_payments where created_at>=t_start and created_at<t_end;
 select coalesce(sum(amount),0) into hall_paid from public.hall_account_payments where created_at>=t_start and created_at<t_end;
 select coalesce(sum(amount),0) into reversals from public.wardheere_payment_reversals where created_at>=t_start and created_at<t_end;
 return base || jsonb_build_object(
  'currency',(select currency from public.wardheere_settings where id=1),
  'hall_booked',gross,'hall_cancelled_adjustment',cancelled,'hall_net_change',gross-cancelled,
  'room_approved_payments',approved,'stay_payments',stay_paid,'hall_payments',hall_paid,'payment_reversals',reversals,
  'hall_payment_reversals',(select coalesce(sum(amount),0) from public.wardheere_payment_reversals where hall_account_id is not null and created_at>=t_start and created_at<t_end),
  'stay_payment_reversals',(select coalesce(sum(amount),0) from public.wardheere_payment_reversals where booking_id is not null and created_at>=t_start and created_at<t_end),
  'net_external_payments',approved+stay_paid+hall_paid-reversals,
  'deposit_collected',(select coalesce(sum(amount),0) from public.deposit_transactions where kind='collection' and created_at>=t_start and created_at<t_end),
  'deposit_refunded',(select coalesce(sum(amount),0) from public.deposit_transactions where kind='refund' and created_at>=t_start and created_at<t_end),
  'deposit_applied',(select coalesce(sum(amount),0) from public.wardheere_deposit_deductions where kind='apply' and created_at>=t_start and created_at<t_end),
  'deposit_new_charge',(select coalesce(sum(amount),0) from public.wardheere_deposit_deductions where kind='charge' and created_at>=t_start and created_at<t_end)
 );
end $$;
revoke all on function public.wardheere_management_report(date,date) from public,anon,authenticated;
grant execute on function public.wardheere_management_report(date,date) to authenticated;
commit;
