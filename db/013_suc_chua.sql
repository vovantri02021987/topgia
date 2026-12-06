-- Sức chứa theo khu PW / PL của từng kho. Mỗi vị trí ô là một vị trí pallet (xếp 1 tầng).
-- Có hàng = vị trí có ít nhất một dòng tồn. Ô đang khóa tính riêng, không tính vào trống hay có hàng.
-- Chỉ người xem được tồn kho (stock.view) mới thấy: nhân viên đếm mù không biết ô trống hay đầy.
create function fn_capacity(p_actor int) returns json language plpgsql stable as $$
begin
  perform fn_require(p_actor, 'map.view');
  if not fn_has(p_actor, 'stock.view') then return null; end if;
  return (with t as (
      select l.wh, l.zone, l.code, l.sku_code, l.locked_note is not null as locked, count(*) as bins,
        count(*) filter (where exists (select 1 from stock s where s.wh = b.wh and s.bin_code = b.code)) as used
      from lanes l join bins b on b.wh = l.wh and b.lane_code = l.code
      where l.zone in ('PL', 'PW') group by l.wh, l.zone, l.code, l.sku_code, l.locked_note)
    select coalesce(json_agg(x order by wh, zone), '[]') from (
      select wh, zone, sum(bins)::int as bins,
        coalesce(sum(used) filter (where not locked), 0)::int as occupied,
        coalesce(sum(bins - used) filter (where not locked), 0)::int as empty,
        coalesce(sum(bins) filter (where locked), 0)::int as locked,
        count(*)::int as lanes, count(*) filter (where used > 0)::int as lanes_used,
        count(*) filter (where zone = 'PL' and sku_code is not null and used = 0 and not locked)::int as pl_refill
      from t group by wh, zone) x);
end $$;
