create table public.meal_photo_usage (
  day date not null, bucket text not null, used integer not null check (used >= 0),
  primary key (day,bucket)
);
alter table public.meal_photo_usage enable row level security;
revoke all on public.meal_photo_usage from public, anon, authenticated;

create function public.claim_meal_photo_slot(member uuid, daily_budget integer)
returns boolean language plpgsql security definer set search_path = '' as $$
declare today date := (now() at time zone 'UTC')::date;
begin
  if member is null or daily_budget is null or daily_budget not between 1 and 10000 then return false; end if;
  perform pg_advisory_xact_lock(40412006);
  if exists (select 1 from public.meal_photo_usage where day=today and
     ((bucket='global' and used>=daily_budget) or (bucket=member::text and used>=5))) then return false; end if;
  delete from public.meal_photo_usage where day < today;
  insert into public.meal_photo_usage values (today,'global',1),(today,member::text,1)
  on conflict(day,bucket) do update set used=public.meal_photo_usage.used+1;
  return true;
end $$;
revoke all on function public.claim_meal_photo_slot(uuid,integer) from public, anon, authenticated;
grant execute on function public.claim_meal_photo_slot(uuid,integer) to service_role;
