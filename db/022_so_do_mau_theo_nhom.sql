-- Sơ đồ kho: mỗi vị trí trả thêm nhóm hàng chiếm nhiều nhất (g) để tô màu theo nhóm; fn_sku_groups cấp tên nhóm cho chú giải.
create or replace function fn_map(p_actor int, p_wh text) returns json language plpgsql as $$
declare see boolean;
begin
  perform fn_require(p_actor, 'map.view');
  see := fn_has(p_actor, 'stock.view');
  return (select coalesce(json_agg(json_build_object('code', l.code, 'zone', l.zone, 'rack', l.rack, 'depth', l.depth, 'sku', l.sku_code, 'locked', l.locked_note,
      'count', (select status from lane_counts c where c.wh = l.wh and c.lane_code = l.code and status <> 'REJECTED' order by (status = 'SUBMITTED') desc limit 1),
      'bins', (select json_agg(json_build_object('n', b.depth_no, 'x', b.gx, 'y', b.gy, 'p', b.near_pillar,
                 'q', case when see then (select coalesce(sum(qty), 0) from stock s where s.wh = b.wh and s.bin_code = b.code) end,
                 -- g: thứ tự nhóm hàng chiếm nhiều nhất trong vị trí (0 = có hàng nhưng chưa phân nhóm); chỉ trả cho người xem được tồn
                 'g', case when see then (select coalesce((select c.sort from skus k join sku_categories c on c.name = k.category where k.code = x.sku_code), 0)
                                           from (select sku_code from stock s where s.wh = b.wh and s.bin_code = b.code and s.qty > 0 group by sku_code order by sum(s.qty) desc limit 1) x) end) order by b.depth_no)
               from bins b where b.wh = l.wh and b.lane_code = l.code)) order by l.code), '[]')
    from lanes l where l.wh = p_wh);
end $$;

create function fn_sku_groups(p_actor int) returns json language plpgsql stable as $$
begin
  perform fn_require(p_actor, 'map.view');
  return (select coalesce(json_agg(json_build_object('n', sort, 'name', name) order by sort), '[]') from sku_categories);
end $$;
