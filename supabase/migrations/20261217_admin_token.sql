-- Token admin = 4 angka terakhir No. HP admin. Dipakai untuk membuka form Input Order WA.
-- Token disimpan di kolom admins.token dan TIDAK bisa dibaca role anon (hanya via fungsi verify_admin_token).

alter table public.admins
  add column if not exists token text
  check (token is null or token ~ '^[0-9]{4}$');

-- anon hanya boleh membaca kolom non-rahasia (baris tetap dibatasi policy "Public can read active admins")
revoke select on public.admins from anon;
grant select (id, code, name, is_active, created_at) on public.admins to anon;

create or replace function public.verify_admin_token(p_admin_id uuid, p_token text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.admins a
    where a.id = p_admin_id
      and a.is_active
      and a.token is not null
      and a.token = p_token
  );
$$;

revoke all on function public.verify_admin_token(uuid, text) from public;
grant execute on function public.verify_admin_token(uuid, text) to anon, authenticated;
