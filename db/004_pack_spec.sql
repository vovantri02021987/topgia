-- Quy cách đóng gói của mã hàng (Dán đơn, Lên chuyền, Đóng màng…): chữ tự do, nhập theo danh mục của kho.
alter table skus add column pack_spec text check (length(pack_spec) <= 100);

create or replace function fn_sku_import(p_actor int, p_rows jsonb) returns json language plpgsql as $$
declare r record; n int := 0;
begin
  perform fn_require(p_actor, 'sku.manage');
  for r in select * from jsonb_to_recordset(p_rows) as x(code text, name text, pack_spec text, uom text, units_per_case int, cases_per_pallet int, shelf_life_days int) loop
    insert into skus(code, name, pack_spec, uom, units_per_case, cases_per_pallet, shelf_life_days)
    values (upper(trim(r.code)), trim(r.name), nullif(trim(r.pack_spec), ''), coalesce(nullif(trim(r.uom), ''), 'Cái'), coalesce(r.units_per_case, 1), r.cases_per_pallet, r.shelf_life_days)
    on conflict (code) do update set name = excluded.name, pack_spec = coalesce(excluded.pack_spec, skus.pack_spec), uom = coalesce(nullif(trim(r.uom), ''), skus.uom),
      units_per_case = coalesce(r.units_per_case, skus.units_per_case), cases_per_pallet = coalesce(r.cases_per_pallet, skus.cases_per_pallet),
      shelf_life_days = coalesce(r.shelf_life_days, skus.shelf_life_days);
    n := n + 1;
  end loop;
  perform fn_audit(p_actor, 'SKU_IMPORT', null, jsonb_build_object('count', n));
  return json_build_object('count', n);
end $$;

create or replace function fn_sku_list(p_actor int, p_q text, p_page int) returns json language plpgsql as $$
declare q text := '%' || coalesce(trim(p_q), '') || '%';
begin
  perform fn_require(p_actor, 'sku.view');
  return json_build_object('total', (select count(*) from skus where code ilike q or name ilike q or pack_spec ilike q),
    'rows', (select coalesce(json_agg(s order by s.code), '[]') from (select * from skus where code ilike q or name ilike q or pack_spec ilike q order by code limit 100 offset (greatest(p_page, 1) - 1) * 100) s));
end $$;
