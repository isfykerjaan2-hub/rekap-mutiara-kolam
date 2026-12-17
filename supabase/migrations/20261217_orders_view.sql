-- Lihat Data Orderan tanpa login: admin hanya bisa melihat order miliknya sendiri setelah token cocok.
-- Percobaan token salah dibatasi: 10 kali per admin per 15 menit.

create table if not exists public.admin_token_failures (
  id bigserial primary key,
  admin_id uuid not null,
  failed_at timestamptz not null default now()
);
create index if not exists admin_token_failures_admin_time_idx
  on public.admin_token_failures (admin_id, failed_at);
alter table public.admin_token_failures enable row level security; -- tanpa policy: tidak bisa diakses langsung
revoke all on public.admin_token_failures from anon, authenticated;

-- Fungsi internal (tidak bisa dipanggil langsung dari browser)
create or replace function public.check_admin_token(p_admin_id uuid, p_token text)
returns boolean
language plpgsql
security definer
set search_path = ''
as $$
declare
  ok boolean;
  recent int;
begin
  select count(*) into recent from public.admin_token_failures
  where admin_id = p_admin_id and failed_at > now() - interval '15 minutes';
  if recent >= 10 then
    return false;
  end if;

  select exists (
    select 1 from public.admins a
    where a.id = p_admin_id and a.is_active and a.token is not null and a.token = p_token
  ) into ok;

  if not ok and exists (select 1 from public.admins where id = p_admin_id) then
    insert into public.admin_token_failures (admin_id) values (p_admin_id);
    delete from public.admin_token_failures where failed_at < now() - interval '1 day';
  end if;
  return ok;
end;
$$;
revoke all on function public.check_admin_token(uuid, text) from public, anon, authenticated;

-- verify_admin_token kini ikut dibatasi percobaannya
create or replace function public.verify_admin_token(p_admin_id uuid, p_token text)
returns boolean
language sql
volatile
security definer
set search_path = ''
as $$
  select public.check_admin_token(p_admin_id, p_token);
$$;
revoke all on function public.verify_admin_token(uuid, text) from public;
grant execute on function public.verify_admin_token(uuid, text) to anon, authenticated;

-- Order milik admin tsb (maks. 1000 terbaru, tanpa raw_chat). null = token tidak cocok / terkunci.
create or replace function public.get_admin_orders(p_admin_id uuid, p_token text)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not public.check_admin_token(p_admin_id, p_token) then
    return null;
  end if;
  return coalesce((
    select jsonb_agg(to_jsonb(x) - 'raw_chat')
    from (
      select * from public.orders o
      where o.admin_id = p_admin_id
      order by o.order_date desc, o.created_at desc
      limit 1000
    ) x
  ), '[]'::jsonb);
end;
$$;
revoke all on function public.get_admin_orders(uuid, text) from public;
grant execute on function public.get_admin_orders(uuid, text) to anon, authenticated;
