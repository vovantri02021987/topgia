-- Danh sách mã hàng được phép lưu theo từng dãy khu PL, kèm đối chiếu hàng đang đặt (đúng / sai / trống / chưa gán).
-- p_rack null: chỉ trả danh sách dãy PL. Không trả số lượng (đếm mù), chỉ trả mã hàng đang có.
create or replace function fn_rack_skus(p_actor int, p_wh text, p_rack text) returns json language plpgsql as $$
declare v_rack text := nullif(upper(trim(coalesce(p_rack, ''))), '');
begin
  perform fn_require(p_actor, 'map.view');
  return json_build_object(
    'racks', (select coalesce(json_agg(r order by r), '[]') from (select distinct rack r from lanes where wh = p_wh and zone = 'PL') x),
    'rows', case when v_rack is null then '[]'::json else (
      select coalesce(json_agg(json_build_object('code', t.code, 'depth', t.depth, 'sku', t.sku_code, 'name', t.name, 'locked', t.locked_note,
          'used', t.used, 'has', t.has,
          'state', case when t.locked_note is not null then 'locked'
                        when t.sku_code is null then case when t.used = 0 then 'free' else 'unassigned' end
                        when exists (select 1 from jsonb_array_elements(t.has) h where h->>'sku' <> t.sku_code) then 'wrong'
                        when t.used = 0 then 'empty' else 'ok' end) order by t.code), '[]')
      from (select l.code, l.depth, l.sku_code, l.locked_note, k.name,
              (select count(distinct b.depth_no) from bins b join stock s on s.wh = b.wh and s.bin_code = b.code where b.wh = l.wh and b.lane_code = l.code) used,
              (select coalesce(jsonb_agg(jsonb_build_object('sku', q.sku_code, 'name', q.name)), '[]'::jsonb)
                 from (select distinct s.sku_code, kk.name from bins b join stock s on s.wh = b.wh and s.bin_code = b.code join skus kk on kk.code = s.sku_code
                       where b.wh = l.wh and b.lane_code = l.code) q) has
            from lanes l left join skus k on k.code = l.sku_code
            where l.wh = p_wh and l.zone = 'PL' and l.rack = v_rack) t) end);
end $$;
