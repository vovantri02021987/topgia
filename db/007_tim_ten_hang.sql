-- Tìm mã hàng theo tên: không phân biệt hoa thường, có dấu hay không dấu, thứ tự từ.
create function fn_fold(t text) returns text language sql immutable as $$
  select lower(translate(normalize(coalesce(t, ''), NFC),
    'àÀáÁạẠảẢãÃâÂầẦấẤậẬẩẨẫẪăĂằẰắẮặẶẳẲẵẴèÈéÉẹẸẻẺẽẼêÊềỀếẾệỆểỂễỄìÌíÍịỊỉỈĩĨòÒóÓọỌỏỎõÕôÔồỒốỐộỘổỔỗỖơƠờỜớỚợỢởỞỡỠùÙúÚụỤủỦũŨưƯừỪứỨựỰửỬữỮỳỲýÝỵỴỷỶỹỸđĐ',
    'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaeeeeeeeeeeeeeeeeeeeeeeiiiiiiiiiioooooooooooooooooooooooooooooooooouuuuuuuuuuuuuuuuuuuuuuyyyyyyyyyydd'))
$$;

create function fn_sku_search(p_actor int, p_q text) returns json language plpgsql stable as $$
declare q text := trim(regexp_replace(fn_fold(p_q), '\s+', ' ', 'g')); words text[];
begin
  perform fn_require(p_actor, 'sku.view');
  if q = '' then return json_build_object('total', 0, 'rows', '[]'::json); end if;
  words := string_to_array(q, ' ');
  return (with m as (
      select s.code, s.name, s.pack_spec, s.uom, fn_fold(s.code) fc, fn_fold(s.name) fname from skus s
      where s.is_active and not exists (select 1 from unnest(words) w where strpos(fn_fold(s.code || ' ' || s.name || ' ' || coalesce(s.pack_spec, '')), w) = 0)),
    r as (select *, row_number() over (order by (fc = q) desc, (strpos(fname, q) = 1) desc, (strpos(fname, q) > 0) desc, length(name), code) rn from m)
    select json_build_object('total', (select count(*) from m),
      'rows', coalesce((select json_agg(json_build_object('code', code, 'name', name, 'packSpec', pack_spec, 'uom', uom) order by rn) from r where rn <= 20), '[]'::json)));
end $$;
