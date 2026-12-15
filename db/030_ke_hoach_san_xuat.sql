-- Kế hoạch sản xuất theo ca: bộ phận kế hoạch tải file Excel kế hoạch của ca (đọc ngay trên trình duyệt), xem trước, xác nhận cảnh báo, phát hành.
-- Kho xem kế hoạch, số line báo "đã ra" và số kho "đã nhận" của ca để chuẩn bị nhận hàng.
-- "Đã nhận" không nhập lại: lấy từ phiếu cất hàng nhà máy (stock_ops RECEIVE, nguồn FACTORY) có giờ cất trong khung ca, cộng mọi kho, đơn vị thùng/kiện.
-- Mỗi ngày/ca có nhiều phiên bản, tối đa một bản đang phát hành. Số line báo gắn với ngày/ca/mã/line nên vẫn giữ khi kế hoạch đổi phiên bản.

-- Vai trò mới: nhân viên kế hoạch (chỉ làm kế hoạch sản xuất).
alter table users drop constraint users_role_check;
alter table users add constraint users_role_check check (role in ('ADMIN','KEEPER','LEAD','DATA','QC','STAFF','PLAN'));
insert into role_permissions(role, perm)
select r, p from (values
  ('ADMIN', 'plan.view plan.manage output.report'), ('PLAN', 'plan.view plan.manage output.report sku.view'),
  ('KEEPER', 'plan.view output.report'), ('LEAD', 'plan.view output.report'), ('DATA', 'plan.view plan.manage'),
  ('QC', 'plan.view'), ('STAFF', 'plan.view')) v(r, ps), unnest(string_to_array(ps, ' ')) p
on conflict do nothing;

create table production_plans(
  id bigserial primary key, plan_day date not null, shift_no smallint not null check (shift_no in (1, 2)), version int not null check (version > 0),
  status text not null default 'DRAFT' check (status in ('DRAFT','PUBLISHED','SUPERSEDED')),
  file_name text check (length(file_name) <= 200),
  lines jsonb not null default '[]' check (jsonb_typeof(lines) = 'array'),
  warnings jsonb not null default '[]' check (jsonb_typeof(warnings) = 'array'),
  uploaded_by int not null references users(id), uploaded_at timestamptz not null default now(),
  published_by int references users(id), published_at timestamptz,
  unique (plan_day, shift_no, version), check ((status = 'DRAFT') or published_at is not null or status = 'SUPERSEDED'));
create unique index production_plans_one_published on production_plans(plan_day, shift_no) where status = 'PUBLISHED';
create index production_plans_day on production_plans(plan_day desc, shift_no, version desc);

create table production_plan_items(
  plan_id bigint not null references production_plans(id), pos int not null, sku_code text not null check (length(sku_code) between 1 and 40),
  name text not null check (length(name) <= 200), known boolean not null, qc_pallet int check (qc_pallet > 0), day_total int check (day_total >= 0),
  primary key (plan_id, sku_code));
create table production_plan_cells(
  plan_id bigint not null, sku_code text not null, line_no int not null check (line_no between 1 and 99),
  qty int not null check (qty > 0 and qty <= 10000000), red boolean not null default false, changed boolean not null default false,
  primary key (plan_id, sku_code, line_no), foreign key (plan_id, sku_code) references production_plan_items(plan_id, sku_code));

-- Line báo sản lượng "đã ra". Chỉ thêm, không sửa, không xóa; báo nhầm thì báo số âm kèm ghi chú.
create table production_outputs(
  id bigserial primary key, plan_day date not null, shift_no smallint not null check (shift_no in (1, 2)),
  sku_code text not null check (length(sku_code) between 1 and 40), line_no int not null check (line_no between 1 and 99),
  qty int not null check (qty <> 0 and abs(qty) <= 1000000), note text check (length(note) <= 300),
  reported_by int not null references users(id), reported_at timestamptz not null default now(), request_id uuid not null unique);
create index production_outputs_shift on production_outputs(plan_day, shift_no, sku_code, line_no);
create trigger t_production_outputs_immutable before update or delete or truncate on production_outputs for each statement execute function fn_immutable();
-- Khung ca kho ngày thường (giờ Việt Nam): ca 1 07–16h, ca 2 16–24h. Khớp shiftWindow(…, sale=false) trong src/lib/chot-ca.ts.
create function fn_plan_window(p_day date, p_no int) returns table(starts_at timestamp, ends_at timestamp) language sql immutable as $$
  select p_day + make_interval(hours => case when p_no = 1 then 7 else 16 end), p_day + make_interval(hours => case when p_no = 1 then 16 else 24 end) $$;
create index stock_ops_factory on stock_ops(at) where kind = 'RECEIVE' and source = 'FACTORY';

-- Lưu bản nháp từ kết quả đọc file trên trình duyệt.
-- p_plan: { day, no, lines:[{no,label,flagged}], items:[{sku,name,qc,total,cells:[{line,qty,red}]}], warnings:[{key,code,message}] }
create function fn_plan_save(p_actor int, p_plan jsonb, p_file text) returns json language plpgsql as $$
declare v_day date; v_no int; v_ver int; v_id bigint; v_warn jsonb; v_pos int := 0; it jsonb; ce jsonb; v_sku text; v_known boolean;
  v_now timestamp := (now() at time zone 'Asia/Ho_Chi_Minh'); w record; v_unknown text[] := '{}';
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
      insert into production_plan_items(plan_id, pos, sku_code, name, known, qc_pallet, day_total)
      values (v_id, v_pos, v_sku, left(trim(coalesce(it->>'name', '')), 200), v_known, (it->>'qc')::int, round((it->>'total')::numeric)::int);
      for ce in select * from jsonb_array_elements(coalesce(it->'cells', '[]')) loop
        insert into production_plan_cells(plan_id, sku_code, line_no, qty, red) values (v_id, v_sku, (ce->>'line')::int, (ce->>'qty')::int, coalesce((ce->>'red')::boolean, false));
      end loop;
    end loop;
  exception
    when unique_violation then raise exception 'Mã hàng hoặc ô line bị trùng trong file. Gộp lại rồi tải lên';
    when check_violation or invalid_text_representation or numeric_value_out_of_range or not_null_violation then
      raise exception 'Số liệu trong file kế hoạch không hợp lệ (số thùng phải là số nguyên dương, QC pallet lớn hơn 0)';
  end;
  if cardinality(v_unknown) > 0 then
    v_warn := v_warn || jsonb_build_array(jsonb_build_object('key', 'UNKNOWN_SKU::', 'code', 'UNKNOWN_SKU',
      'message', cardinality(v_unknown) || ' mã chưa có trong danh mục mã hàng của WMS, kho chưa đối chiếu được số đã nhận: ' || left(array_to_string(v_unknown, ', '), 220))); end if;
  update production_plans set warnings = v_warn where id = v_id;
  perform fn_audit(p_actor, 'PLAN_UPLOAD', to_char(v_day, 'YYYY-MM-DD') || ' ca ' || v_no || ' v' || v_ver,
    jsonb_build_object('id', v_id, 'file', p_file, 'items', v_pos, 'warnings', jsonb_array_length(v_warn)));
  return json_build_object('id', v_id, 'version', v_ver, 'warnings', v_warn);
end $$;

-- Phát hành bản nháp. Mọi cảnh báo phải được người tải lên xác nhận. Ô "thay đổi" = chữ đỏ trong file hoặc khác số so với bản đang phát hành.
create function fn_plan_publish(p_actor int, p_id bigint, p_ack jsonb) returns json language plpgsql as $$
declare p production_plans; v_old bigint; v_missing text; v_changed int; v_removed int := 0;
begin
  perform fn_require(p_actor, 'plan.manage');
  select * into p from production_plans where id = p_id;
  if p.id is null then raise exception 'Không có bản kế hoạch này'; end if;
  perform pg_advisory_xact_lock(hashtext('production_plan:' || p.plan_day || ':' || p.shift_no));
  select * into p from production_plans where id = p_id for update;
  if p.status <> 'DRAFT' then raise exception 'Bản kế hoạch v% không còn là bản nháp (đã phát hành hoặc đã có bản mới hơn)', p.version; end if;
  if jsonb_typeof(coalesce(p_ack, '[]')) <> 'array' then raise exception 'Danh sách xác nhận không hợp lệ'; end if;
  select string_agg(w->>'message', '; ') into v_missing from jsonb_array_elements(p.warnings) w
  where not coalesce(p_ack, '[]') ? (w->>'key');
  if v_missing is not null then raise exception 'Chưa xác nhận cảnh báo: %', left(v_missing, 400); end if;
  -- Lưu nháp trước giờ vào ca nhưng phát hành sau giờ vào ca: vẫn phải xác nhận cảnh báo trễ.
  if (now() at time zone 'Asia/Ho_Chi_Minh') >= (select starts_at from fn_plan_window(p.plan_day, p.shift_no)) and not coalesce(p_ack, '[]') ? 'LATE_UPLOAD::' then
    raise exception 'Chưa xác nhận cảnh báo: đã qua giờ vào ca %, kho có thể đã nhận hàng theo bản trước', p.shift_no; end if;
  select id into v_old from production_plans where plan_day = p.plan_day and shift_no = p.shift_no and status = 'PUBLISHED' for update;
  update production_plan_cells c set changed = c.red or (v_old is not null and c.qty is distinct from
      (select o.qty from production_plan_cells o where o.plan_id = v_old and o.sku_code = c.sku_code and o.line_no = c.line_no))
  where c.plan_id = p.id;
  if v_old is not null then
    select count(*) into v_removed from production_plan_cells o where o.plan_id = v_old
      and not exists (select 1 from production_plan_cells c where c.plan_id = p.id and c.sku_code = o.sku_code and c.line_no = o.line_no);
    update production_plans set status = 'SUPERSEDED' where id = v_old;
  end if;
  update production_plans set status = 'PUBLISHED', published_by = p_actor, published_at = now() where id = p.id;
  select count(*) into v_changed from production_plan_cells where plan_id = p.id and changed;
  perform fn_audit(p_actor, 'PLAN_PUBLISH', to_char(p.plan_day, 'YYYY-MM-DD') || ' ca ' || p.shift_no || ' v' || p.version,
    jsonb_build_object('id', p.id, 'replaced', v_old, 'changed', v_changed, 'removed', v_removed));
  return json_build_object('id', p.id, 'version', p.version, 'changed', v_changed, 'removed', v_removed);
end $$;

-- Một bản kế hoạch đầy đủ (dùng chung cho xem trước bản nháp và bảng của ca).
create function fn_plan_json(p_id bigint) returns json language sql stable as $$
  select json_build_object('id', p.id, 'day', p.plan_day, 'no', p.shift_no, 'version', p.version, 'status', p.status, 'file', p.file_name,
    'lines', p.lines, 'warnings', p.warnings, 'uploaded_by', u.name, 'uploaded_at', p.uploaded_at, 'published_by', pu.name, 'published_at', p.published_at,
    'items', (select coalesce(json_agg(json_build_object('sku', i.sku_code, 'name', i.name, 'known', i.known, 'qc', i.qc_pallet, 'total', i.day_total,
        'cells', (select coalesce(json_agg(json_build_object('line', c.line_no, 'qty', c.qty, 'red', c.red, 'changed', c.changed) order by c.line_no), '[]')
                  from production_plan_cells c where c.plan_id = i.plan_id and c.sku_code = i.sku_code)) order by i.pos), '[]')
      from production_plan_items i where i.plan_id = p.id))
  from production_plans p join users u on u.id = p.uploaded_by left join users pu on pu.id = p.published_by where p.id = p_id $$;

create function fn_plan_get(p_actor int, p_id bigint) returns json language plpgsql stable as $$
begin
  perform fn_require(p_actor, 'plan.view');
  if not exists (select 1 from production_plans where id = p_id) then raise exception 'Không có bản kế hoạch này'; end if;
  return fn_plan_json(p_id);
end $$;

-- Bảng của ca: bản đang phát hành (null nếu chưa có), số line báo theo mã/line, số kho đã nhận theo mã trong khung ca.
create function fn_plan_board(p_actor int, p_day date, p_no int) returns json language plpgsql stable as $$
declare v_id bigint; w record;
begin
  perform fn_require(p_actor, 'plan.view');
  if p_no not in (1, 2) then raise exception 'Ca phải là 1 hoặc 2'; end if;
  select id into v_id from production_plans where plan_day = p_day and shift_no = p_no and status = 'PUBLISHED';
  select * into w from fn_plan_window(p_day, p_no);
  return json_build_object(
    'can', json_build_object('manage', fn_has(p_actor, 'plan.manage'), 'report', fn_has(p_actor, 'output.report')),
    'day', p_day, 'no', p_no, 'starts_at', w.starts_at, 'ends_at', w.ends_at,
    'plan', case when v_id is null then null else fn_plan_json(v_id) end,
    'drafts', (select coalesce(json_agg(json_build_object('id', id, 'version', version, 'uploaded_at', uploaded_at) order by version desc), '[]')
      from production_plans where plan_day = p_day and shift_no = p_no and status = 'DRAFT'),
    'reported', (select coalesce(json_agg(json_build_object('sku', sku_code, 'line', line_no, 'qty', q) order by sku_code, line_no), '[]') from
      (select sku_code, line_no, sum(qty)::int q from production_outputs where plan_day = p_day and shift_no = p_no group by sku_code, line_no having sum(qty) <> 0) x),
    'received', (select coalesce(json_agg(json_build_object('sku', sku_code, 'qty', q) order by sku_code), '[]') from
      (select sku_code, sum(qty)::int q from stock_ops where kind = 'RECEIVE' and source = 'FACTORY'
         and at >= (w.starts_at at time zone 'Asia/Ho_Chi_Minh') and at < (w.ends_at at time zone 'Asia/Ho_Chi_Minh') group by sku_code) x));
end $$;

-- Các phiên bản trong khoảng ngày, mới nhất trước.
create function fn_plan_list(p_actor int, p_from date, p_to date) returns json language plpgsql stable as $$
begin
  perform fn_require(p_actor, 'plan.view');
  return (select coalesce(json_agg(x), '[]') from (
    select p.id, p.plan_day "day", p.shift_no "no", p.version, p.status, p.file_name "file", u.name uploaded_by, p.uploaded_at, pu.name published_by, p.published_at,
      (select coalesce(sum(qty), 0) from production_plan_cells c where c.plan_id = p.id)::int qty,
      (select count(*) from production_plan_cells c where c.plan_id = p.id and c.changed)::int changed
    from production_plans p join users u on u.id = p.uploaded_by left join users pu on pu.id = p.published_by
    where p.plan_day between p_from and p_to order by p.plan_day desc, p.shift_no desc, p.version desc limit 200) x);
end $$;

-- Line báo số thùng đã ra. Số âm để sửa lần báo nhầm, bắt buộc ghi chú, không làm tổng của mã/line âm.
create function fn_output_report(p_actor int, p_day date, p_no int, p_sku text, p_line int, p_qty int, p_note text, p_request uuid) returns json language plpgsql as $$
declare o production_outputs; v_sku text := upper(trim(coalesce(p_sku, ''))); v_total int; v_note text := nullif(left(trim(coalesce(p_note, '')), 300), '');
begin
  perform fn_require(p_actor, 'output.report');
  select * into o from production_outputs where request_id = p_request;
  if o.id is not null then
    if o.reported_by <> p_actor then raise exception 'Mã yêu cầu đã được dùng'; end if;
    return json_build_object('id', o.id, 'total', (select sum(qty) from production_outputs where plan_day = o.plan_day and shift_no = o.shift_no and sku_code = o.sku_code and line_no = o.line_no), 'repeat', true);
  end if;
  if p_no not in (1, 2) then raise exception 'Ca phải là 1 hoặc 2'; end if;
  if p_day > fn_today() or p_day < fn_today() - 1 then raise exception 'Chỉ báo sản lượng cho ca của hôm nay hoặc hôm qua'; end if;
  if not exists (select 1 from production_plans where plan_day = p_day and shift_no = p_no and status = 'PUBLISHED') then
    raise exception 'Ca % ngày % chưa có kế hoạch phát hành', p_no, to_char(p_day, 'DD/MM/YYYY'); end if;
  if coalesce(p_qty, 0) = 0 or abs(p_qty) > 1000000 then raise exception 'Số thùng phải khác 0 và hợp lý'; end if;
  if p_qty < 0 and v_note is null then raise exception 'Báo số âm để sửa thì phải ghi lý do'; end if;
  perform pg_advisory_xact_lock(hashtext('production_output:' || p_day || ':' || p_no || ':' || v_sku || ':' || p_line));
  select coalesce(sum(qty), 0) + p_qty into v_total from production_outputs where plan_day = p_day and shift_no = p_no and sku_code = v_sku and line_no = p_line;
  if v_total < 0 then raise exception 'Tổng đã báo của mã % line % sẽ âm (%). Kiểm tra lại số sửa', v_sku, p_line, v_total; end if;
  insert into production_outputs(plan_day, shift_no, sku_code, line_no, qty, note, reported_by, request_id)
  values (p_day, p_no, v_sku, p_line, p_qty, v_note, p_actor, p_request) returning * into o;
  perform fn_audit(p_actor, 'OUTPUT_REPORT', to_char(p_day, 'YYYY-MM-DD') || ' ca ' || p_no || ' line ' || p_line,
    jsonb_build_object('id', o.id, 'sku', v_sku, 'qty', p_qty, 'total', v_total, 'note', v_note));
  return json_build_object('id', o.id, 'total', v_total, 'repeat', false);
end $$;
