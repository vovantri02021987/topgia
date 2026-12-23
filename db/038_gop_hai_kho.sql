-- Tab Dữ liệu và Cài đặt không lọc theo kho: truyền p_wh = 'ALL' để gộp kho SG2 (6000) và kho 8000. Truyền mã kho cụ thể vẫn chạy như cũ.



create or replace function fn_stock_list(p_actor int, p_wh text, p_q text, p_page int, p_size int) returns json language plpgsql as $$
declare q text := '%' || coalesce(trim(p_q), '') || '%';
begin
  perform fn_require(p_actor, 'stock.view');
  return (with f as (select s.wh, s.bin_code as bin, s.sku_code as sku, k.name, s.lot_code as lot, s.mfg_date as mfg, s.exp_date as exp, s.qty, k.uom,
      s.exp_date - (now() at time zone 'Asia/Ho_Chi_Minh')::date as days
    from stock s join skus k on k.code = s.sku_code where (p_wh = 'ALL' or s.wh = p_wh) and (s.bin_code ilike q or s.sku_code ilike q or k.name ilike q or s.lot_code ilike q))
    select json_build_object('total', (select count(*) from f), 'qty', (select coalesce(sum(qty), 0) from f),
      'rows', (select coalesce(json_agg(x), '[]') from (select * from f order by sku, exp, wh, bin limit least(p_size, 20000) offset (greatest(p_page, 1) - 1) * p_size) x)));
end $$;

create or replace function fn_movement_list(p_actor int, p_wh text, p_q text, p_page int, p_size int) returns json language plpgsql as $$
declare q text := '%' || coalesce(trim(p_q), '') || '%';
begin
  perform fn_require(p_actor, 'stock.view');
  return (with f as (select m.wh, m.id, m.at, m.type, m.doc_ref as doc, m.bin_code as bin, m.sku_code as sku, k.name, m.lot_code as lot, m.qty_change as change, m.qty_after as after, k.uom, u.name as by,
      o.source, o.ref, case m.type when 'MOVE_OUT' then o.to_bin when 'MOVE_IN' then o.from_bin end as other
    from stock_movements m join skus k on k.code = m.sku_code join users u on u.id = m.actor_id left join stock_ops o on o.doc_no = m.doc_ref
    where (p_wh = 'ALL' or m.wh = p_wh) and (m.bin_code ilike q or m.sku_code ilike q or k.name ilike q or m.lot_code ilike q or m.doc_ref ilike q))
    select json_build_object('total', (select count(*) from f),
      'rows', (select coalesce(json_agg(x), '[]') from (select * from f order by id desc limit least(p_size, 20000) offset (greatest(p_page, 1) - 1) * p_size) x)));
end $$;

create or replace function fn_assign_slots(p_actor int, p_wh text, p_rows jsonb) returns json language plpgsql as $$
declare r record; l lanes; v_sku text; v_wh text; n int := 0;
begin
  perform fn_require(p_actor, 'slot.assign');
  for r in select * from jsonb_to_recordset(p_rows) as x(lane text, sku text) loop
    v_wh := p_wh;
    if p_wh = 'ALL' then
      if (select count(*) from lanes where code = upper(trim(r.lane))) > 1 then raise exception 'Hàng % có ở cả hai kho, hãy chọn một kho', r.lane; end if;
      select wh into v_wh from lanes where code = upper(trim(r.lane));
    end if;
    select * into l from lanes where wh = v_wh and code = upper(trim(r.lane)) for update;
    if l.code is null then raise exception 'Không có hàng %', r.lane; end if;
    if l.zone <> 'PL' then raise exception 'Chỉ gán mã hàng cố định cho hàng PL (% không phải PL)', l.code; end if;
    v_sku := nullif(upper(trim(coalesce(r.sku, ''))), '');
    if v_sku is not null and not exists (select 1 from skus where code = v_sku) then raise exception 'Không có SKU %', v_sku; end if;
    if v_sku is not null and exists (select 1 from stock s join bins b on b.wh = s.wh and b.code = s.bin_code
         where b.wh = v_wh and b.lane_code = l.code and s.sku_code <> v_sku) then
      raise exception 'Hàng % đang chứa mã hàng khác, không gán được %', l.code, v_sku; end if;
    update lanes set sku_code = v_sku where wh = v_wh and code = l.code;
    perform fn_audit(p_actor, 'SLOT_ASSIGN', l.code, jsonb_build_object('wh', v_wh, 'from', l.sku_code, 'to', v_sku));
    n := n + 1;
  end loop;
  return json_build_object('count', n);
end $$;

create or replace function fn_stock_by_sku(p_actor int, p_wh text, p_q text, p_status text, p_page int, p_size int) returns json language plpgsql as $$
declare q text := '%' || coalesce(trim(p_q), '') || '%'; today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
begin
  perform fn_require(p_actor, 'stock.view');
  if p_status is not null and p_status not in ('OUT', 'LOW', 'OK') then raise exception 'Trạng thái không hợp lệ'; end if;
  return (with st as (select sku_code, sum(qty)::int as qty from stock where (p_wh = 'ALL' or wh = p_wh) group by sku_code),
      tot as (select sku_code, sum(qty)::int as qty from stock group by sku_code),
      pl as (select c.sku_code, sum(c.qty)::int as qty from production_plan_cells c join production_plans p on p.id = c.plan_id
        where p.status = 'PUBLISHED' and p.plan_day between today and today + 1 group by c.sku_code),
      asg as (select distinct sku_code from lanes where (p_wh = 'ALL' or wh = p_wh) and sku_code is not null),
      base as (select k.code as sku, k.name, k.uom, k.cases_per_pallet as per_pallet, coalesce(st.qty, 0) as qty, ss.qty as safety, coalesce(pl.qty, 0) as plan_qty, (asg.sku_code is not null) as assigned, sa.avg_normal, sa.avg_7d, sa.as_of as sales_as_of, coalesce(tot.qty, 0) as total_qty
        from skus k left join st on st.sku_code = k.code left join (select sku_code, sum(qty)::int as qty from sku_safety where p_wh = 'ALL' or wh = p_wh group by sku_code) ss on ss.sku_code = k.code
        left join pl on pl.sku_code = k.code left join asg on asg.sku_code = k.code left join sku_sales_avg sa on sa.sku_code = k.code left join tot on tot.sku_code = k.code
        where k.is_active and (coalesce(st.qty, 0) > 0 or ss.qty is not null or asg.sku_code is not null)),
      f as (select *, case when qty <= 0 then 'OUT' when safety is not null and safety > 0 and qty < safety then 'LOW' else 'OK' end as status from base),
      s as (select * from f where (sku ilike q or name ilike q) and (p_status is null or status = p_status))
    select json_build_object('total', (select count(*) from s), 'qty', (select coalesce(sum(qty), 0) from s),
      'counts', (select json_build_object('all', count(*), 'OUT', count(*) filter (where status = 'OUT'), 'LOW', count(*) filter (where status = 'LOW'), 'OK', count(*) filter (where status = 'OK')) from f where sku ilike q or name ilike q),
      'rows', (select coalesce(json_agg(x), '[]') from (select * from s order by case status when 'OUT' then 0 when 'LOW' then 1 else 2 end, sku limit least(p_size, 20000) offset (greatest(p_page, 1) - 1) * p_size) x)));
end $$;

-- Tồn an toàn: 'ALL' = một mức chung cho cả Củ Chi (lưu ở kho 8000, xóa dòng kho khác); đọc 'ALL' = cộng các kho.
create or replace function fn_sku_safety_set(p_actor int, p_wh text, p_rows jsonb) returns json language plpgsql as $$
declare r record; n int := 0; bad text; v_wh text := case when p_wh = 'ALL' then '8000' else p_wh end;
begin
  perform fn_require(p_actor, 'sku.manage');
  if p_wh <> 'ALL' and not exists (select 1 from warehouses where code = p_wh) then raise exception 'Không có kho "%"', p_wh; end if;
  if jsonb_typeof(p_rows) <> 'array' or jsonb_array_length(p_rows) = 0 then raise exception 'Chưa có dòng nào để lưu'; end if;
  select string_agg(distinct x.sku, ', ') into bad from jsonb_to_recordset(p_rows) as x(sku text, qty int) where not exists (select 1 from skus k where k.code = x.sku);
  if bad is not null then raise exception 'Không có mã hàng: %', bad; end if;
  for r in select * from jsonb_to_recordset(p_rows) as x(sku text, qty int) loop
    if r.qty is null then delete from sku_safety where (p_wh = 'ALL' or wh = p_wh) and sku_code = r.sku;
    else
      if r.qty < 0 or r.qty > 10000000 then raise exception 'Tồn an toàn của % phải từ 0 đến 10.000.000', r.sku; end if;
      insert into sku_safety(wh, sku_code, qty, updated_by) values (v_wh, r.sku, r.qty, p_actor)
      on conflict (wh, sku_code) do update set qty = excluded.qty, updated_by = excluded.updated_by, updated_at = now();
      if p_wh = 'ALL' then delete from sku_safety where sku_code = r.sku and wh <> v_wh; end if; -- gộp: một mức cho cả Củ Chi, lưu ở kho 8000
    end if;
    n := n + 1;
  end loop;
  perform fn_audit(p_actor, 'SKU_SAFETY', p_wh, jsonb_build_object('count', n));
  return json_build_object('count', n);
end $$;
