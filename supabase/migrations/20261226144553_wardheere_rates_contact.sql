-- Prepared for owner review: apply only to the intended hotel database.
-- Existing booking totals are snapshots and are deliberately not changed.
begin;
do $$
begin
  if exists (
    select 1 from public.room_types
    where lower(name) in ('single room', 'double room', 'vip room')
      and booking_code is distinct from case lower(name)
        when 'single room' then 'single' when 'double room' then 'double' else 'vip' end
  ) then
    raise exception 'Room type name is already assigned to a different booking code; resolve before applying rates';
  end if;
end $$;

insert into public.room_types (name, description, capacity, base_price, booking_code)
values
  ('Single room', 'A room for one guest.', 1, 25, 'single'),
  ('Double room', 'A room for two guests.', 2, 40, 'double'),
  ('VIP room', 'A VIP double room.', 2, 50, 'vip')
on conflict (booking_code) do update set base_price = excluded.base_price;

-- The booking trigger gives room overrides priority over the type price.
-- Clear overrides for these three categories so future bookings use the confirmed rates.
update public.rooms r set price_override = null
from public.room_types t
where r.room_type_id = t.id and t.booking_code in ('single', 'double', 'vip')
  and r.price_override is not null;

-- Preserve payment accounts, email and every other setting.
update public.hotel_settings
set name = 'Hotel Wardheere', address = 'Makah al Mukaramah, Mogadishu, Somalia', phone = '617667792'
where id = 1;
commit;
