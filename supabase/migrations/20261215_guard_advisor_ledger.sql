-- Uniformance only. Existing roles and RLS policies remain unchanged.
begin;
create or replace function public.guard_advisor_ledger()
returns trigger language plpgsql set search_path = pg_catalog as $guard$
declare
  current_version integer;
  incoming_version integer;
  k text;
  item jsonb;
begin
  if old.key like 'kv:auraRevision:%' or old.key like 'kv:auraEvent:%' then
    raise exception 'Advisor evidence is immutable';
  end if;
  if old.key <> 'kv:auraLedgerV2' then
    if tg_op='DELETE' then return old; end if;
    if new.key='kv:auraLedgerV2' or new.key like 'kv:auraRevision:%' or new.key like 'kv:auraEvent:%' then
      raise exception 'Reserved advisor key';
    end if;
    return new;
  end if;
  if tg_op='DELETE' or new.key is distinct from old.key then raise exception 'Cannot remove advisor ledger'; end if;
  current_version := coalesce(substring(old.value->>'model' from '-v([0-9]+)$')::integer,0);
  incoming_version := coalesce(substring(new.value->>'model' from '^scada-burner-v([0-9]+)$')::integer,0);
  if incoming_version < greatest(177,current_version)
     or new.value->>'ver' is distinct from '2'
     or (new.value->>'revision')::bigint is distinct from coalesce((old.value->>'revision')::bigint,0)+1
     or jsonb_typeof(new.value->'rows') is distinct from 'object'
     or jsonb_typeof(old.value->'rows') is distinct from 'object' then
    raise exception 'Stale or malformed advisor ledger';
  end if;
  for k,item in select * from jsonb_each(old.value->'rows') loop
    if new.value->'rows'->k is distinct from item then raise exception 'Frozen shift is immutable'; end if;
  end loop;
  for k,item in select * from jsonb_each(new.value->'rows') loop
    if not ((old.value->'rows') ? k) and (item->>'model' is distinct from new.value->>'model'
       or item->'input'->'survey'->>'dt' is distinct from k or item->>'fingerprint' is null) then
      raise exception 'Missing advisor provenance';
    end if;
  end loop;
  new.updated_at := greatest(clock_timestamp(),old.updated_at+interval '1 microsecond');
  return new;
end;
$guard$;
create or replace trigger guard_advisor_ledger before update or delete on public.app_settings
for each row execute function public.guard_advisor_ledger();
commit;
