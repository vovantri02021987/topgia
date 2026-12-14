-- Chốt ca TMĐT: trưởng ca đọc file JST "Quản lý phiếu phát hàng" ngay trên trình duyệt, app tính số liệu bàn giao ĐVVC của ca,
-- trưởng ca bấm "Xác nhận bàn giao" để lưu lại ai, lúc nào, số liệu bao nhiêu. Chỉ lưu số đếm và mã đơn nội bộ KDPP quá hạn,
-- không lưu tên, địa chỉ, số điện thoại hay mã số thuế người nhận. Bản ghi chốt ca không sửa, không xóa; chốt lại thì thêm bản ghi mới.
-- Khung ca (giờ Việt Nam): ngày thường ca 1 07–16h, ca 2 16–24h; ngày sale ca 1 07–19h, ca 2 19h–07h sáng hôm sau.
insert into role_permissions(role, perm) values
  ('ADMIN', 'shift.close'), ('KEEPER', 'shift.close'), ('LEAD', 'shift.close'),
  ('ADMIN', 'shift.view'), ('KEEPER', 'shift.view'), ('LEAD', 'shift.view'), ('DATA', 'shift.view')
on conflict do nothing;

create table shift_closes(
  id bigserial primary key, wh text not null references warehouses(code),
  shift_day date not null, shift_no smallint not null check (shift_no in (1, 2)), sale boolean not null,
  starts_at timestamp not null, ends_at timestamp not null,
  closed_by int not null references users(id), closed_at timestamptz not null default now(),
  handed int not null check (handed >= 0), not_scanned int not null check (not_scanned >= 0), not_shipped int not null check (not_shipped >= 0),
  total int generated always as (handed + not_scanned + not_shipped) stored,
  kdpp_waiting int not null check (kdpp_waiting >= 0), kdpp_overdue int not null check (kdpp_overdue between 0 and kdpp_waiting), kdpp_soon int not null check (kdpp_soon >= 0),
  kdpp_overdue_ids jsonb not null default '[]' check (jsonb_typeof(kdpp_overdue_ids) = 'array'),
  by_carrier jsonb not null default '{}' check (jsonb_typeof(by_carrier) = 'object'),
  note text check (length(note) <= 1000), file_name text check (length(file_name) <= 200),
  file_rows int check (file_rows >= 0), file_orders int check (file_orders >= 0), data_until timestamp,
  request_id uuid not null unique, check (ends_at > starts_at));
create index shift_closes_day on shift_closes(wh, shift_day desc, shift_no, closed_at desc);
create trigger t_shift_close_immutable before update or delete or truncate on shift_closes for each statement execute function fn_immutable();
create index audit_logs_actor on audit_logs(actor_id, at desc);

create function fn_shift_window(p_day date, p_no int, p_sale boolean) returns table(starts_at timestamp, ends_at timestamp) language sql immutable as $$
  select p_day + make_interval(hours => 7), p_day + make_interval(hours => case when p_no = 1 then case when p_sale then 19 else 16 end else case when p_sale then 31 else 24 end end)
$$;

-- p_data: { day, no, sale, handed, not_scanned, not_shipped, kdpp_waiting, kdpp_overdue, kdpp_soon, kdpp_overdue_ids[], by_carrier{}, note, file_name, file_rows, file_orders, data_until }
create function fn_shift_close(p_actor int, p_wh text, p_data jsonb, p_request uuid) returns json language plpgsql as $$
declare r shift_closes; w record; v_day date; v_no int; v_sale boolean; v_ids jsonb; v_dv jsonb; v_today date := (now() at time zone 'Asia/Ho_Chi_Minh')::date;
  n int := 0; k text; v jsonb;
begin
  perform fn_require(p_actor, 'shift.close');
  select * into r from shift_closes where request_id = p_request;
  if found then return json_build_object('id', r.id, 'repeat', true); end if;
  if not exists (select 1 from warehouses where code = p_wh) then raise exception 'Không có kho %', p_wh; end if;
  begin
    v_day := (p_data->>'day')::date; v_no := (p_data->>'no')::int; v_sale := coalesce((p_data->>'sale')::boolean, false);
  exception when others then raise exception 'Ngày hoặc ca không hợp lệ'; end;
  if v_day is null or v_no not in (1, 2) then raise exception 'Chọn ngày và ca 1 hoặc ca 2'; end if;
  if v_day > v_today or v_day < v_today - 7 then raise exception 'Chỉ chốt được ca trong 7 ngày gần nhất'; end if;
  select * into w from fn_shift_window(v_day, v_no, v_sale);
  if (now() at time zone 'Asia/Ho_Chi_Minh') < w.starts_at then raise exception 'Ca này chưa bắt đầu'; end if;
  v_ids := coalesce(p_data->'kdpp_overdue_ids', '[]'::jsonb); v_dv := coalesce(p_data->'by_carrier', '{}'::jsonb);
  if jsonb_typeof(v_ids) <> 'array' or jsonb_array_length(v_ids) > 300
     or exists (select 1 from jsonb_array_elements(v_ids) x where jsonb_typeof(x) <> 'string' or length(x #>> '{}') > 40) then
    raise exception 'Danh sách mã đơn KDPP quá hạn không hợp lệ (tối đa 300 mã)'; end if;
  if jsonb_typeof(v_dv) <> 'object' then raise exception 'Số liệu theo ĐVVC không hợp lệ'; end if;
  for k, v in select * from jsonb_each(v_dv) loop
    n := n + 1;
    if n > 60 or length(k) > 80 or jsonb_typeof(v) <> 'number' or (v #>> '{}')::numeric < 0 then raise exception 'Số liệu theo ĐVVC không hợp lệ'; end if;
  end loop;
  begin
    insert into shift_closes(wh, shift_day, shift_no, sale, starts_at, ends_at, closed_by, handed, not_scanned, not_shipped,
        kdpp_waiting, kdpp_overdue, kdpp_soon, kdpp_overdue_ids, by_carrier, note, file_name, file_rows, file_orders, data_until, request_id)
      values (p_wh, v_day, v_no, v_sale, w.starts_at, w.ends_at, p_actor, (p_data->>'handed')::int, (p_data->>'not_scanned')::int, (p_data->>'not_shipped')::int,
        (p_data->>'kdpp_waiting')::int, (p_data->>'kdpp_overdue')::int, (p_data->>'kdpp_soon')::int, v_ids, v_dv,
        nullif(left(trim(coalesce(p_data->>'note', '')), 1000), ''), left(p_data->>'file_name', 200), (p_data->>'file_rows')::int, (p_data->>'file_orders')::int,
        (p_data->>'data_until')::timestamp, p_request)
      returning * into r;
  exception
    when not_null_violation then raise exception 'Thiếu số liệu chốt ca. Đọc lại file JST rồi bấm xác nhận';
    when check_violation or invalid_text_representation or numeric_value_out_of_range or datetime_field_overflow or invalid_datetime_format then
      raise exception 'Số liệu chốt ca không hợp lệ. Đọc lại file JST rồi bấm xác nhận';
  end;
  perform fn_audit(p_actor, 'SHIFT_CLOSE', to_char(v_day, 'YYYY-MM-DD') || ' ca ' || v_no || case when v_sale then ' sale' else '' end,
    jsonb_build_object('wh', p_wh, 'handed', r.handed, 'total', r.total, 'kdpp_overdue', r.kdpp_overdue, 'id', r.id));
  return json_build_object('id', r.id, 'repeat', false, 'closed_at', r.closed_at);
end $$;

-- Lịch sử chốt ca của một kho, mới nhất trước. p_day lọc một ngày ca (null = tất cả).
create function fn_shift_list(p_actor int, p_wh text, p_page int, p_day date default null) returns json language plpgsql stable as $$
begin
  perform fn_require(p_actor, 'shift.view');
  return json_build_object(
    'can', json_build_object('close', fn_has(p_actor, 'shift.close')),
    'total', (select count(*) from shift_closes where wh = p_wh and (p_day is null or shift_day = p_day)),
    'rows', (select coalesce(json_agg(x), '[]') from (
      select s.id, s.shift_day "day", s.shift_no "no", s.sale, s.starts_at, s.ends_at, s.closed_at, u.name "by", s.handed, s.not_scanned, s.not_shipped, s.total,
        case when s.total = 0 then null else round(s.handed::numeric / s.total, 4) end rate, s.kdpp_waiting, s.kdpp_overdue, s.kdpp_soon, s.kdpp_overdue_ids,
        s.by_carrier, s.note, s.file_name, s.file_orders, s.data_until
      from shift_closes s join users u on u.id = s.closed_by
      where s.wh = p_wh and (p_day is null or s.shift_day = p_day)
      order by s.shift_day desc, s.shift_no desc, s.id desc limit 50 offset (greatest(p_page, 1) - 1) * 50) x));
end $$;

-- Nhật ký có lọc theo người, thao tác và khoảng ngày (giờ Việt Nam); kèm số thao tác theo người trong khoảng lọc.
drop function fn_audit_list(int, int);
create function fn_audit_list(p_actor int, p_page int, p_user int default null, p_action text default null, p_from date default null, p_to date default null)
returns json language plpgsql stable as $$
declare v_from timestamptz := (p_from::timestamp at time zone 'Asia/Ho_Chi_Minh'); v_to timestamptz := ((p_to + 1)::timestamp at time zone 'Asia/Ho_Chi_Minh');
begin
  perform fn_require(p_actor, 'audit.view');
  return (with f as (select a.* from audit_logs a
      where (p_user is null or a.actor_id = p_user) and (p_action is null or a.action = p_action)
        and (v_from is null or a.at >= v_from) and (v_to is null or a.at < v_to))
    select json_build_object(
      'total', (select count(*) from f),
      'rows', (select coalesce(json_agg(x), '[]') from
        (select f.id, f.at, u.name as by, f.action, f.ref, f.data from f left join users u on u.id = f.actor_id order by f.id desc limit 100 offset (greatest(p_page, 1) - 1) * 100) x),
      'by_user', (select coalesce(json_agg(x order by x.n desc), '[]') from
        (select f.actor_id id, u.name, u.role, count(*) n, max(f.at) last_at from f left join users u on u.id = f.actor_id group by f.actor_id, u.name, u.role) x),
      'users', (select coalesce(json_agg(json_build_object('id', id, 'name', name, 'emp', emp_code) order by name), '[]') from users),
      'actions', (select coalesce(json_agg(action order by action), '[]') from (select distinct action from audit_logs) d)));
end $$;
