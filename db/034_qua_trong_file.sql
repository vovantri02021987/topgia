-- Quà khuyến mãi ghi trong file kế hoạch: khối dưới dòng nhãn line, mỗi dòng một món quà
-- (B tên quà, C tổng số quà, D combo, các cột line = số quà của line đó). Lưu theo từng bản kế hoạch (từng ca).
alter table production_plans add column gifts jsonb not null default '[]' check (jsonb_typeof(gifts) = 'array');

-- p_gifts: [{name, combo, cells:[{line, qty}]}]. Chỉ sửa được bản nháp.
create function fn_plan_gifts(p_actor int, p_id bigint, p_gifts jsonb) returns json language plpgsql as $$
declare v jsonb := '[]'; g jsonb; c jsonb; v_cells jsonb; v_name text; v_line int; v_qty int;
begin
  perform fn_require(p_actor, 'plan.manage');
  if not exists (select 1 from production_plans where id = p_id and status = 'DRAFT') then raise exception 'Chỉ ghi quà vào bản nháp kế hoạch'; end if;
  if jsonb_typeof(coalesce(p_gifts, '[]')) <> 'array' or jsonb_array_length(coalesce(p_gifts, '[]')) > 30 then raise exception 'Danh sách quà không hợp lệ (tối đa 30 dòng)'; end if;
  for g in select * from jsonb_array_elements(coalesce(p_gifts, '[]')) loop
    v_name := left(nullif(trim(g->>'name'), ''), 100);
    if v_name is null then continue; end if;
    v_cells := '[]';
    for c in select * from jsonb_array_elements(coalesce(g->'cells', '[]')) loop
      v_line := (c->>'line')::int; v_qty := (c->>'qty')::int;
      if v_line is null or v_line not between 1 and 99 or v_qty is null or v_qty <= 0 or v_qty > 10000000 then raise exception 'Số quà theo line không hợp lệ (quà "%")', v_name; end if;
      v_cells := v_cells || jsonb_build_object('line', v_line, 'qty', v_qty);
    end loop;
    if jsonb_array_length(v_cells) = 0 then continue; end if;
    v := v || jsonb_build_object('name', v_name, 'combo', left(nullif(trim(g->>'combo'), ''), 100), 'cells', v_cells);
  end loop;
  update production_plans set gifts = v where id = p_id;
  return json_build_object('id', p_id, 'gifts', jsonb_array_length(v));
end $$;

create or replace function fn_plan_json(p_id bigint) returns json language sql stable as $$
  select json_build_object('id', p.id, 'day', p.plan_day, 'no', p.shift_no, 'version', p.version, 'status', p.status, 'file', p.file_name,
    'lines', p.lines, 'warnings', p.warnings, 'gifts', p.gifts, 'uploaded_by', u.name, 'uploaded_at', p.uploaded_at, 'published_by', pu.name, 'published_at', p.published_at,
    'items', (select coalesce(json_agg(json_build_object('sku', i.sku_code, 'name', i.name, 'known', i.known, 'qc', i.qc_pallet, 'total', i.day_total,
        'cells', (select coalesce(json_agg(json_build_object('line', c.line_no, 'qty', c.qty, 'red', c.red, 'changed', c.changed) order by c.line_no), '[]')
                  from production_plan_cells c where c.plan_id = i.plan_id and c.sku_code = i.sku_code)) order by i.pos), '[]')
      from production_plan_items i where i.plan_id = p.id))
  from production_plans p join users u on u.id = p.uploaded_by left join users pu on pu.id = p.published_by where p.id = p_id $$;
