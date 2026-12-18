-- Combo quà trong kế hoạch sản xuất: danh mục quà theo mã combo (người có quyền plan.manage khai báo).
-- Màn Kế hoạch ca dùng danh mục này để đánh dấu line đang chạy combo và hiện chi tiết quà; mã chưa khai báo thì tự nhận diện từ tên trong file (chữ "+", "quà", "tặng", "kèm", "combo").
-- is_combo = false: đánh dấu mã có chữ giống combo nhưng không phải combo (tắt nhận diện theo tên).

create table combo_gifts(
  sku_code text primary key check (length(sku_code) between 1 and 40),
  is_combo boolean not null default true,
  gifts jsonb not null default '[]' check (jsonb_typeof(gifts) = 'array' and jsonb_array_length(gifts) <= 20),
  note text check (length(note) <= 300),
  set_by int not null references users(id), set_at timestamptz not null default now(),
  check (is_combo or jsonb_array_length(gifts) = 0));

create function fn_combo_list(p_actor int) returns json language plpgsql stable as $$
begin
  perform fn_require(p_actor, 'plan.view');
  return coalesce((select json_agg(json_build_object('sku', g.sku_code, 'combo', g.is_combo, 'gifts', g.gifts, 'note', g.note,
      'name', (select name from skus where code = g.sku_code), 'set_by', (select name from users where id = g.set_by), 'set_at', g.set_at) order by g.sku_code)
    from combo_gifts g), '[]');
end $$;

-- p_gifts: [{name, qty}] (qty = số quà mỗi thùng, có thể trống). p_combo null = xóa khai báo (quay về nhận diện theo tên).
create function fn_combo_set(p_actor int, p_sku text, p_combo boolean, p_gifts jsonb, p_note text) returns json language plpgsql as $$
declare v_sku text := trim(p_sku); v_gifts jsonb := '[]'; g jsonb; v_name text; v_qty numeric;
begin
  perform fn_require(p_actor, 'plan.manage');
  if v_sku is null or v_sku = '' or length(v_sku) > 40 then raise exception 'Mã combo không hợp lệ'; end if;
  if p_combo is null then
    delete from combo_gifts where sku_code = v_sku;
    perform fn_audit(p_actor, 'COMBO_GIFTS', v_sku, jsonb_build_object('cleared', true));
    return json_build_object('sku', v_sku, 'cleared', true);
  end if;
  if p_combo then
    for g in select * from jsonb_array_elements(coalesce(p_gifts, '[]')) loop
      v_name := nullif(trim(g->>'name'), '');
      if v_name is null then continue; end if;
      if length(v_name) > 100 then raise exception 'Tên quà dài quá 100 ký tự'; end if;
      v_qty := nullif(g->>'qty', '')::numeric;
      if v_qty is not null and (v_qty <= 0 or v_qty > 1000) then raise exception 'Số quà mỗi thùng phải từ 0 đến 1000'; end if;
      v_gifts := v_gifts || jsonb_build_object('name', v_name, 'qty', v_qty);
    end loop;
    if jsonb_array_length(v_gifts) = 0 then raise exception 'Combo phải có ít nhất một món quà'; end if;
    if jsonb_array_length(v_gifts) > 20 then raise exception 'Tối đa 20 món quà mỗi combo'; end if;
  end if;
  insert into combo_gifts(sku_code, is_combo, gifts, note, set_by) values (v_sku, p_combo, v_gifts, nullif(trim(p_note), ''), p_actor)
  on conflict (sku_code) do update set is_combo = excluded.is_combo, gifts = excluded.gifts, note = excluded.note, set_by = excluded.set_by, set_at = now();
  perform fn_audit(p_actor, 'COMBO_GIFTS', v_sku, jsonb_build_object('combo', p_combo, 'gifts', v_gifts, 'note', nullif(trim(p_note), '')));
  return json_build_object('sku', v_sku, 'combo', p_combo, 'gifts', v_gifts);
end $$;
