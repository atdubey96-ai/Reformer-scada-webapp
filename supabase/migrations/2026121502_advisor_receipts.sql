-- The database timestamps new rows. Existing shifts are never backdated.
begin;
create or replace function public.stamp_advisor_shift()
returns trigger language plpgsql set search_path = pg_catalog as $stamp$
declare
  k text;
  item jsonb;
  at_ms bigint;
  receipt bigint := floor(extract(epoch from clock_timestamp()) * 1000);
  timely boolean;
begin
  if old.key <> 'kv:auraLedgerV2' then return new; end if;
  if coalesce(substring(new.value->>'model' from '^scada-burner-v([0-9]+)$')::integer,0)<178 then
    raise exception 'Refresh advisor before appending';
  end if;
  for k,item in select * from jsonb_each(new.value->'rows') loop
    if (old.value->'rows') ? k then continue; end if;
    if k !~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}T[0-9]{2}:[0-9]{2}$'
       or item->>'mode' is distinct from 'information' or item->'issued' is distinct from 'false'::jsonb then
      raise exception 'Invalid shadow record';
    end if;
    at_ms := extract(epoch from (k::timestamp at time zone 'Asia/Kolkata')) * 1000;
    if at_ms>receipt or (item#>>'{input,survey,at}')::bigint is distinct from at_ms then
      raise exception 'Invalid survey time';
    end if;
    timely := coalesce(item->'prospective'='true'::jsonb and
      k ~ 'T(06|14|22):00$' and receipt-at_ms<=1200000 and
      (item->>'calculatedAt')::bigint between at_ms and receipt and
      jsonb_typeof(item->'forecast')='object',false);
    new.value := jsonb_set(new.value,array['rows',k],item ||
      jsonb_build_object('receivedAt',receipt,'prospective',timely));
  end loop;
  return new;
end;
$stamp$;
-- PostgreSQL executes the immutable-row guard before this receipt trigger by name.
create or replace trigger stamp_advisor_shift before update on public.app_settings
for each row when (old.key='kv:auraLedgerV2') execute function public.stamp_advisor_shift();
-- The event namespace already has insert-only protection from guard_advisor_ledger.
insert into public.app_settings(key,value)
values ('kv:auraEvent:trial-v178',jsonb_build_object('model','scada-burner-v178',
  'start',extract(epoch from (date_bin('8 hours',now(),timestamptz '2000-01-01 06:00:00+05:30')+interval '8 hours'))::bigint*1000))
on conflict (key) do nothing;
commit;
