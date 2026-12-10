-- Additive IST-aligned hourly/shift history RPC with 3-decimal analyzer precision.
-- Keeps existing public.tube_life_hourly untouched for zero breaking change.
create or replace function public.tube_life_hourly_v2(
  p_tags text[],
  p_from timestamptz default now() - interval '400 days'
)
returns jsonb
language sql
stable
security invoker
set search_path = public
as $$
  select coalesce(
    jsonb_agg(
      jsonb_build_object(
        't', h.tag_id,
        'h', h.hr_ist,
        'ts', h.max_ts,
        'v', h.v,
        'lo', h.lo
      )
      order by h.hr_ist
    ),
    '[]'::jsonb
  )
  from (
    select
      tag_id,
      (date_trunc('hour', recorded_at at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata') as hr_ist,
      max(recorded_at) as max_ts,
      round(avg(value)::numeric, 3)::float8 as v,
      round(min(value)::numeric, 3)::float8 as lo
    from public.plant_data_history
    where tag_id = any(p_tags)
      and recorded_at >= p_from
      and value is not null
    group by tag_id, (date_trunc('hour', recorded_at at time zone 'Asia/Kolkata') at time zone 'Asia/Kolkata')
  ) h;
$$;

grant execute on function public.tube_life_hourly_v2(text[], timestamptz) to anon, authenticated;
