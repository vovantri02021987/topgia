-- Tìm mọi vị trí pallet đang chứa một mã hàng (để tô sáng trên Sơ đồ kho). Chỉ đọc; cần quyền xem tồn
-- vì kết quả cho biết hàng nào nằm ở đâu và bao nhiêu (nhân viên đếm mù không được thấy).
create or replace function fn_stock_locate(p_actor int, p_wh text, p_sku text) returns json language plpgsql stable as $$
declare k skus; v_sku text := upper(trim(p_sku));
begin
  perform fn_require(p_actor, 'stock.view');
  select * into k from skus where code = v_sku;
  if k.code is null then raise exception 'Không có mã hàng %', p_sku; end if;
  return json_build_object('sku', k.code, 'name', k.name, 'uom', k.uom,
    'bins', (select coalesce(json_agg(json_build_object('lane', b.lane_code, 'n', b.depth_no, 'bin', b.code, 'qty', x.qty, 'lots', x.lots) order by b.lane_code, b.depth_no), '[]'::json)
             from (select bin_code, sum(qty) qty, count(*) lots from stock where wh = p_wh and sku_code = k.code group by bin_code) x
             join bins b on b.wh = p_wh and b.code = x.bin_code),
    'others', (select coalesce(json_agg(json_build_object('wh', wh, 'bins', n, 'qty', q) order by wh), '[]'::json)
               from (select wh, count(distinct bin_code) n, sum(qty) q from stock where wh <> p_wh and sku_code = k.code group by wh) o));
end $$;
