-- Phiếu kiểm đếm: mỗi dòng trả thêm tên hàng, quy cách đóng gói, đơn vị tính (để hiển thị cột mới).
create or replace function fn_count_list(p_actor int, p_wh text, p_status text, p_page int) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'count.view');
  return json_build_object(
    'total', (select count(*) from lane_counts where wh = p_wh and status = p_status),
    'rows', (select coalesce(json_agg(x), '[]') from (
      select c.id, c.doc_no as "docNo", c.lane_code as lane, c.kind, c.status, c.counted_at as at, c.counted_by as "byId", u.name as by, d.name as decider, c.note,
        (select coalesce(json_agg(json_build_object('depth', n.depth_no, 'sku', n.sku_code, 'name', k.name, 'packSpec', k.pack_spec, 'uom', k.uom, 'lot', n.lot_code, 'exp', n.exp_date, 'qty', n.qty) order by n.depth_no), '[]') from lane_count_lines n join skus k on k.code = n.sku_code where n.count_id = c.id) as lines,
        (select coalesce(sum(s.qty), 0) from stock s join bins b on b.wh = s.wh and b.code = s.bin_code where b.wh = c.wh and b.lane_code = c.lane_code) as "systemQty",
        (select coalesce(sum(qty), 0) from lane_count_lines n where n.count_id = c.id) as "countQty"
      from lane_counts c join users u on u.id = c.counted_by left join users d on d.id = c.decided_by
      where c.wh = p_wh and c.status = p_status order by c.counted_at desc limit 50 offset (greatest(p_page, 1) - 1) * 50) x));
end $$;
