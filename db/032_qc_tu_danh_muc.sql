-- Kế hoạch sản xuất: file nhà máy để QC pallet trống hoặc 1 cho mã chưa điền QC.
-- Khi lưu bản nháp, mã thiếu QC lấy QC pallet (thùng/pallet) trong danh mục mã hàng WMS (skus.cases_per_pallet) nếu có.
create or replace function fn_plan_save(p_actor int, p_plan jsonb, p_file text) returns json language plpgsql as $$
declare v_day date; v_no int; v_ver int; v_id bigint; v_warn jsonb; v_pos int := 0; it jsonb; ce jsonb; v_sku text; v_known boolean;
  v_now timestamp := (now() at time zone 'Asia/Ho_Chi_Minh'); w record; v_unknown text[] := '{}'; v_qc int; v_filled text[] := '{}';
begin
  perform fn_require(p_actor, 'plan.manage');
  begin
    v_day := (p_plan->>'day')::date; v_no := (p_plan->>'no')::int;
  exception when others then raise exception 'Ngày hoặc ca của kế hoạch không hợp lệ'; end;
  if v_day is null or v_no not in (1, 2) then raise exception 'Kế hoạch phải có ngày và ca 1 hoặc ca 2'; end if;
  if v_day < fn_today() - 7 or v_day > fn_today() + 14 then raise exception 'Ngày kế hoạch % không nằm trong khoảng 7 ngày trước đến 14 ngày tới', to_char(v_day, 'DD/MM/YYYY'); end if;
  if jsonb_typeof(p_plan->'items') <> 'array' or jsonb_array_length(p_plan->'items') = 0 then raise exception 'File kế hoạch không có dòng mã hàng nào'; end if;
  if jsonb_array_length(p_plan->'items') > 500 then raise exception 'File kế hoạch quá 500 mã hàng'; end if;
  if jsonb_typeof(p_plan->'lines') <> 'array' or jsonb_array_length(p_plan->'lines') > 99 then raise exception 'Danh sách line không hợp lệ'; end if;
  v_warn := coalesce(p_plan->'warnings', '[]');
  if jsonb_typeof(v_warn) <> 'array' or jsonb_array_length(v_warn) > 300
     or exists (select 1 from jsonb_array_elements(v_warn) x where jsonb_typeof(x->'key') <> 'string' or length(x->>'key') > 120 or length(coalesce(x->>'message', '')) > 300) then
    raise exception 'Danh sách cảnh báo không hợp lệ'; end if;
  perform pg_advisory_xact_lock(hashtext('production_plan:' || v_day || ':' || v_no));
  select coalesce(max(version), 0) + 1 into v_ver from production_plans where plan_day = v_day and shift_no = v_no;
  update production_plans set status = 'SUPERSEDED' where plan_day = v_day and shift_no = v_no and status = 'DRAFT';
  if exists (select 1 from production_plans where plan_day = v_day and shift_no = v_no and status = 'PUBLISHED') then
    v_warn := v_warn || jsonb_build_array(jsonb_build_object('key', 'ALREADY_PUBLISHED::', 'code', 'ALREADY_PUBLISHED',
      'message', 'Ca này đã có kế hoạch phát hành. Phát hành bản này sẽ thay bản cũ, ô thay đổi được tô đỏ trên màn hình kho.')); end if;
  select * into w from fn_plan_window(v_day, v_no);
  if v_now >= w.starts_at then
    v_warn := v_warn || jsonb_build_array(jsonb_build_object('key', 'LATE_UPLOAD::', 'code', 'LATE_UPLOAD',
      'message', 'Tải lên sau giờ vào ca (' || to_char(w.starts_at, 'HH24:MI DD/MM') || '). Kho có thể đã bắt đầu nhận hàng theo bản trước.')); end if;
  begin
    insert into production_plans(plan_day, shift_no, version, file_name, lines, uploaded_by)
    values (v_day, v_no, v_ver, left(nullif(trim(coalesce(p_file, '')), ''), 200),
      coalesce((select jsonb_agg(jsonb_build_object('no', (l->>'no')::int, 'label', left(nullif(trim(coalesce(l->>'label', '')), ''), 40), 'flagged', coalesce((l->>'flagged')::boolean, false)) order by (l->>'no')::int)
        from jsonb_array_elements(p_plan->'lines') l), '[]'), p_actor)
    returning id into v_id;
    for it in select * from jsonb_array_elements(p_plan->'items') loop
      v_pos := v_pos + 1; v_sku := upper(trim(coalesce(it->>'sku', '')));
      if v_sku = '' then raise exception 'Dòng % thiếu mã hàng', v_pos; end if;
      v_known := exists (select 1 from skus where code = v_sku);
      if not v_known then v_unknown := array_append(v_unknown, v_sku); end if;
      -- File không có QC (trống, 0 hoặc 1): lấy QC pallet trong danh mục mã hàng của WMS.
      v_qc := nullif((it->>'qc')::int, 0);
      if v_qc is null or v_qc <= 1 then
        select cases_per_pallet into v_qc from skus where code = v_sku;
        if v_qc is not null then v_filled := array_append(v_filled, v_sku); end if;
      end if;
      insert into production_plan_items(plan_id, pos, sku_code, name, known, qc_pallet, day_total)
      values (v_id, v_pos, v_sku, left(trim(coalesce(it->>'name', '')), 200), v_known, v_qc, round((it->>'total')::numeric)::int);
      for ce in select * from jsonb_array_elements(coalesce(it->'cells', '[]')) loop
        insert into production_plan_cells(plan_id, sku_code, line_no, qty, red) values (v_id, v_sku, (ce->>'line')::int, (ce->>'qty')::int, coalesce((ce->>'red')::boolean, false));
      end loop;
    end loop;
  exception
    when unique_violation then raise exception 'Mã hàng hoặc ô line bị trùng trong file. Gộp lại rồi tải lên';
    when check_violation or invalid_text_representation or numeric_value_out_of_range or not_null_violation then
      raise exception 'Số liệu trong file kế hoạch không hợp lệ (số thùng phải là số nguyên dương, QC pallet lớn hơn 0)';
  end;
  -- Mã đã lấy được QC từ danh mục: bỏ cảnh báo thiếu QC / pallet lẻ do file gửi lên.
  if cardinality(v_filled) > 0 then
    v_warn := coalesce((select jsonb_agg(x) from jsonb_array_elements(v_warn) x
      where not (x->>'code' = 'MISSING_QC' and split_part(x->>'key', ':', 2) = any(v_filled))), '[]');
    select jsonb_agg(x) into v_warn from (select x from jsonb_array_elements(v_warn) x union all
      select jsonb_build_object('key', 'FRACTIONAL_PALLET:' || c.sku_code || ':' || c.line_no, 'code', 'FRACTIONAL_PALLET',
        'message', 'Line ' || c.line_no || ' mã ' || c.sku_code || ': ' || c.qty || ' thùng / ' || i.qc_pallet || ' (QC danh mục) = ' || round(c.qty::numeric / i.qc_pallet, 1) || ' pallet, có pallet lẻ.')
      from production_plan_cells c join production_plan_items i on i.plan_id = c.plan_id and i.sku_code = c.sku_code
      where c.plan_id = v_id and c.sku_code = any(v_filled) and c.qty % i.qc_pallet <> 0) y(x);
    v_warn := coalesce(v_warn, '[]');
  end if;
  if cardinality(v_unknown) > 0 then
    v_warn := v_warn || jsonb_build_array(jsonb_build_object('key', 'UNKNOWN_SKU::', 'code', 'UNKNOWN_SKU',
      'message', cardinality(v_unknown) || ' mã chưa có trong danh mục mã hàng của WMS, kho chưa đối chiếu được số đã nhận: ' || left(array_to_string(v_unknown, ', '), 220))); end if;
  update production_plans set warnings = v_warn where id = v_id;
  perform fn_audit(p_actor, 'PLAN_UPLOAD', to_char(v_day, 'YYYY-MM-DD') || ' ca ' || v_no || ' v' || v_ver,
    jsonb_build_object('id', v_id, 'file', p_file, 'items', v_pos, 'warnings', jsonb_array_length(v_warn)));
  return json_build_object('id', v_id, 'version', v_ver, 'warnings', v_warn);
end $$;

