-- Tồn kho an toàn theo mã hàng và kho (đơn vị thùng/kiện, cùng đơn vị với bảng tồn). Thẻ "Tồn kho theo SKU" ở tab Dữ liệu dùng bảng này.
create table sku_safety(
  wh text not null references warehouses(code), sku_code text not null references skus(code),
  qty int not null check (qty >= 0 and qty <= 10000000),
  updated_by int not null references users(id), updated_at timestamptz not null default now(),
  primary key (wh, sku_code));

-- Đặt/xóa tồn an toàn hàng loạt. p_rows: [{"sku":"A1","qty":500}], qty null = bỏ khai báo. Sai một dòng thì không dòng nào được lưu.
create function fn_sku_safety_set(p_actor int, p_wh text, p_rows jsonb) returns json language plpgsql as $$
declare r record; n int := 0; bad text;
begin
  perform fn_require(p_actor, 'sku.manage');
  if not exists (select 1 from warehouses where code = p_wh) then raise exception 'Không có kho "%"', p_wh; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'Chưa có dòng nào để lưu'; end if;
  select string_agg(distinct x.sku, ', ') into bad from jsonb_to_recordset(p_rows) as x(sku text, qty int) where not exists (select 1 from skus k where k.code = x.sku);
  if bad is not null then raise exception 'Không có mã hàng: %', bad; end if;
  for r in select * from jsonb_to_recordset(p_rows) as x(sku text, qty int) loop
    if r.qty is null then delete from sku_safety where wh = p_wh and sku_code = r.sku;
    else
      if r.qty < 0 or r.qty > 10000000 then raise exception 'Tồn an toàn của % phải từ 0 đến 10.000.000', r.sku; end if;
      insert into sku_safety(wh, sku_code, qty, updated_by) values (p_wh, r.sku, r.qty, p_actor)
      on conflict (wh, sku_code) do update set qty = excluded.qty, updated_by = excluded.updated_by, updated_at = now();
    end if;
    n := n + 1;
  end loop;
  perform fn_audit(p_actor, 'SKU_SAFETY', p_wh, jsonb_build_object('count', n));
  return json_build_object('count', n);
end $$;

-- Tồn theo từng mã trong một kho. Trạng thái: OUT (hết tồn: tồn 0 mà đã khai báo tồn an toàn hoặc đang gán hàng PL), LOW (0 < tồn < tồn an toàn), OK (còn lại).
-- plan_qty = số thùng trong kế hoạch SX đã phát hành của hôm nay và ngày mai (giờ VN), dùng để đề xuất phương án.
create function fn_stock_by_sku(p_actor int, p_wh text, p_q text, p_status text, p_page int, p_size int) returns json language plpgsql as $$
declare q text := '%' || coalesce(trim(p_q), '') || '%'; today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  perform fn_require(p_actor, 'stock.view');
  if p_status is not null and p_status not in ('OUT', 'LOW', 'OK') then raise exception 'Trạng thái không hợp lệ'; end if;
  return (with st as (select sku_code, sum(qty)::int as qty from stock where wh = p_wh group by sku_code),
      pl as (select c.sku_code, sum(c.qty)::int as qty from production_plan_cells c join production_plans p on p.id = c.plan_id
        where p.status = 'PUBLISHED' and p.plan_day between today and today + 1 group by c.sku_code),
      asg as (select distinct sku_code from lanes where wh = p_wh and sku_code is not null),
      base as (select k.code as sku, k.name, k.uom, k.cases_per_pallet as per_pallet, coalesce(st.qty, 0) as qty, ss.qty as safety, coalesce(pl.qty, 0) as plan_qty, (asg.sku_code is not null) as assigned
        from skus k left join st on st.sku_code = k.code left join sku_safety ss on ss.wh = p_wh and ss.sku_code = k.code
        left join pl on pl.sku_code = k.code left join asg on asg.sku_code = k.code
        where k.is_active and (coalesce(st.qty, 0) > 0 or ss.qty is not null or asg.sku_code is not null)),
      f as (select *, case when qty <= 0 then 'OUT' when safety is not null and safety > 0 and qty < safety then 'LOW' else 'OK' end as status from base),
      s as (select * from f where (sku ilike q or name ilike q) and (p_status is null or status = p_status))
    select json_build_object('total', (select count(*) from s), 'qty', (select coalesce(sum(qty), 0) from s),
      'counts', (select json_build_object('all', count(*), 'OUT', count(*) filter (where status = 'OUT'), 'LOW', count(*) filter (where status = 'LOW'), 'OK', count(*) filter (where status = 'OK')) from f where sku ilike q or name ilike q),
      'rows', (select coalesce(json_agg(x), '[]') from (select * from s order by case status when 'OUT' then 0 when 'LOW' then 1 else 2 end, sku limit least(p_size, 20000) offset (greatest(p_page, 1) - 1) * p_size) x)));
end $$;
