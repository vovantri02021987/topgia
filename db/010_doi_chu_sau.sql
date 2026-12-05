-- Đổi chữ "sâu" thành "ô" trong thông báo của database ("Vị trí sâu phải từ…" -> "Vị trí ô phải từ…"). Chỉ đổi chữ, không đổi xử lý.
do $do$
declare f record;
begin
  for f in select p.oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prokind = 'f' and (p.prosrc like '%ị trí sâu%') loop
    execute replace(replace(pg_get_functiondef(f.oid), 'Vị trí sâu', 'Vị trí ô'), 'vị trí sâu', 'vị trí ô');
  end loop;
end $do$;
