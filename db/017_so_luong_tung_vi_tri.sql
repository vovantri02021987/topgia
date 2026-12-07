-- Cất nhiều vị trí pallet trong một lần, mỗi vị trí có số lượng riêng.
-- Mỗi phần tử p_spots có thể mang "pallets" và "loose"; thiếu thì dùng p_pallets / p_loose mặc định (giữ tương thích bản 016).
create or replace function fn_putaway_many(p_actor int, p_wh text, p_spots jsonb, p_sku text, p_lot text, p_mfg date, p_exp date, p_pallets int, p_loose int, p_source text, p_ref text, p_request uuid) returns json language plpgsql as $$
declare r record; v_n int := 0; v_qty bigint := 0; v_res json; v_docs text[] := '{}'; v_to text[] := '{}'; v_rep boolean := false; v_seen text[] := '{}'; v_key text; v_lane text;
begin
  perform fn_require(p_actor, 'stock.receive');
  if p_spots is null or jsonb_typeof(p_spots) <> 'array' or jsonb_array_length(p_spots) < 1 then raise exception 'Chọn ít nhất một vị trí pallet'; end if;
  if jsonb_array_length(p_spots) > 60 then raise exception 'Mỗi lần cất tối đa 60 vị trí pallet'; end if;
  for r in select upper(trim(x.lane)) as lane, x.depth, x.pallets, x.loose from jsonb_to_recordset(p_spots) as x(lane text, depth int, pallets int, loose int) order by 1, 2 loop
    if r.depth is null then raise exception 'Thiếu vị trí pallet của hàng %', r.lane; end if;
    v_lane := (fn_find_lane(p_wh, r.lane)).code;
    v_key := v_lane || '-' || r.depth;
    if v_key = any(v_seen) then raise exception 'Vị trí % bị chọn hai lần', v_key; end if;
    v_seen := v_seen || v_key; v_n := v_n + 1;
    v_res := fn_putaway(p_actor, p_wh, v_lane, r.depth, p_sku, p_lot, p_mfg, p_exp, coalesce(r.pallets, p_pallets), coalesce(r.loose, p_loose), p_source, p_ref, md5(p_request::text || ':' || v_key)::uuid);
    v_qty := v_qty + coalesce((v_res->>'qty')::bigint, 0);
    v_docs := v_docs || (v_res->>'docNo'); v_to := v_to || (v_res->>'to');
    v_rep := v_rep or coalesce((v_res->>'repeat')::boolean, false);
  end loop;
  return json_build_object('count', v_n, 'qty', case when fn_has(p_actor, 'stock.view') then v_qty end, 'docs', to_json(v_docs), 'to', to_json(v_to), 'repeat', v_rep);
end $$;
