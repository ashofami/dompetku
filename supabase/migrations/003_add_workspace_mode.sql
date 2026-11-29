-- 003_add_workspace_mode.sql
-- Menambahkan dukungan multi-workspace: 'pribadi' (Keuangan Pribadi) dan 'sekolah' (Bendahara Sekolah)

alter table public.categories
  add column if not exists workspace text not null default 'pribadi'
  check (workspace in ('pribadi', 'sekolah'));

alter table public.transactions
  add column if not exists workspace text not null default 'pribadi'
  check (workspace in ('pribadi', 'sekolah'));

-- Pastikan kategori sekolah yang mungkin sudah pernah tersimpan sebelumnya ditandai sebagai workspace 'sekolah'
update public.categories
set workspace = 'sekolah'
where (type = 'income' and name in ('Tabungan', 'BOS', 'KJP', 'SPP', 'Pendapatan Akhir Tahun'))
   or (type = 'expense' and name in (
     'ATK & Administrasi',
     'Kegiatan Pembelajaran',
     'Kegiatan Siswa',
     'Ujian & Evaluasi',
     'Sarana & Prasarana',
     'Kebersihan & Sanitasi',
     'Listrik, Air & Internet',
     'Pemeliharaan Gedung',
     'Honorarium & Jasa',
     'Konsumsi',
     'Transportasi & Perjalanan Dinas',
     'Kesehatan & Keamanan',
     'Seragam & Perlengkapan',
     'Pajak & Administrasi Bank'
   ));

-- Perbarui constraint unik pada tabel categories menjadi (user_id, workspace, type, name)
alter table public.categories
  drop constraint if exists categories_user_id_name_type_key;

alter table public.categories
  drop constraint if exists categories_user_id_workspace_type_name_key;

alter table public.categories
  add constraint categories_user_id_workspace_type_name_key
  unique (user_id, workspace, type, name);

create index if not exists categories_user_workspace_idx on public.categories (user_id, workspace, type);
create index if not exists transactions_user_workspace_idx on public.transactions (user_id, workspace, transaction_date);
create index if not exists transactions_workspace_type_idx on public.transactions (user_id, workspace, type, transaction_date);

-- Perbarui trigger handle_new_user agar menyertakan kategori default untuk kedua workspace ('pribadi' & 'sekolah')
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, email)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email, '@', 1)),
    new.email
  )
  on conflict (id) do update set
    email = excluded.email,
    full_name = coalesce(profiles.full_name, excluded.full_name),
    updated_at = now();

  insert into public.categories (user_id, workspace, name, type)
  values
    (new.id, 'pribadi', 'Gaji', 'income'),
    (new.id, 'pribadi', 'Freelance', 'income'),
    (new.id, 'pribadi', 'Bonus', 'income'),
    (new.id, 'pribadi', 'Investasi', 'income'),
    (new.id, 'pribadi', 'Bisnis', 'income'),
    (new.id, 'pribadi', 'Hadiah', 'income'),
    (new.id, 'pribadi', 'Lain-lain', 'income'),
    (new.id, 'pribadi', 'Makan', 'expense'),
    (new.id, 'pribadi', 'Jajan', 'expense'),
    (new.id, 'pribadi', 'Hiburan', 'expense'),
    (new.id, 'pribadi', 'Transportasi', 'expense'),
    (new.id, 'pribadi', 'Belanja', 'expense'),
    (new.id, 'pribadi', 'Tagihan', 'expense'),
    (new.id, 'pribadi', 'Kesehatan', 'expense'),
    (new.id, 'pribadi', 'Pendidikan', 'expense'),
    (new.id, 'pribadi', 'Lain-lain', 'expense'),
    (new.id, 'sekolah', 'Tabungan', 'income'),
    (new.id, 'sekolah', 'BOS', 'income'),
    (new.id, 'sekolah', 'KJP', 'income'),
    (new.id, 'sekolah', 'SPP', 'income'),
    (new.id, 'sekolah', 'Pendapatan Akhir Tahun', 'income'),
    (new.id, 'sekolah', 'ATK & Administrasi', 'expense'),
    (new.id, 'sekolah', 'Kegiatan Pembelajaran', 'expense'),
    (new.id, 'sekolah', 'Kegiatan Siswa', 'expense'),
    (new.id, 'sekolah', 'Ujian & Evaluasi', 'expense'),
    (new.id, 'sekolah', 'Sarana & Prasarana', 'expense'),
    (new.id, 'sekolah', 'Kebersihan & Sanitasi', 'expense'),
    (new.id, 'sekolah', 'Listrik, Air & Internet', 'expense'),
    (new.id, 'sekolah', 'Pemeliharaan Gedung', 'expense'),
    (new.id, 'sekolah', 'Honorarium & Jasa', 'expense'),
    (new.id, 'sekolah', 'Konsumsi', 'expense'),
    (new.id, 'sekolah', 'Transportasi & Perjalanan Dinas', 'expense'),
    (new.id, 'sekolah', 'Kesehatan & Keamanan', 'expense'),
    (new.id, 'sekolah', 'Seragam & Perlengkapan', 'expense'),
    (new.id, 'sekolah', 'Pajak & Administrasi Bank', 'expense')
  on conflict (user_id, workspace, type, name) do nothing;

  return new;
end;
$$;
