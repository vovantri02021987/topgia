-- Ca nhà máy theo giờ thực tế: ca 1 07:00–19:00, ca 2 19:00–07:00 sáng hôm sau (ca 2 mang ngày bắt đầu ca).
-- Thêm giờ chạy kế hoạch của từng line trong ca, và nút "Dừng chuyền": ghi line, ca, giờ dừng, lý do, giờ chạy lại.
-- Giờ chạy thực tế của line = thời gian đã qua của ca − thời gian dừng nằm trong ca.

create or replace function fn_plan_window(p_day date, p_no int) returns table(starts_at timestamp, ends_at timestamp) language sql immutable as $$
  select p_day + make_interval(hours => case when p_no = 1 then 7 else 19 end), p_day + make_interval(hours => case when p_no = 1 then 19 else 31 end) $$;

-- Ca nhà máy đang chạy (giờ VN). Trước 7h sáng thuộc ca 2 của hôm trước.
create function fn_plan_current() returns table(plan_day date, shift_no int) language sql stable as $$
  select case when extract(hour from t) < 7 then t::date - 1 else t::date end, case when extract(hour from t) >= 7 and extract(hour from t) < 19 then 1 else 2 end
  from (select now() at time zone 'Asia/Ho_Chi_Minh' t) x $$;

-- Ai đang xem kế hoạch cũng bấm được Dừng chuyền / Chạy lại (công nhân, tổ trưởng, kho, QC).
insert into role_permissions(role, perm)
select r, 'line.stop' from unnest(array['ADMIN','KEEPER','LEAD','DATA','QC','STAFF','PLAN']) r
on conflict do nothing;

create table line_stops(
  id bigserial primary key, line_no int not null check (line_no between 1 and 99),
  plan_day date not null, shift_no smallint not null check (shift_no in (1, 2)),
  reason text not null check (reason in ('MAY_HU','NGUYEN_LIEU','DIEN','CHAT_LUONG','KHAC')),
  note text check (length(note) <= 300),
  stopped_by int not null references users(id), stopped_at timestamptz not null default now(),
  resumed_by int references users(id), resumed_at timestamptz, resume_note text check (length(resume_note) <= 300),
  request_id uuid not null unique,
  check ((resumed_at is null) = (resumed_by is null)), check (resumed_at is null or resumed_at >= stopped_at),
  check (reason <> 'KHAC' or note is not null));
-- Mỗi line chỉ có một lần dừng đang mở (dừng có thể kéo sang ca sau).
create unique index line_stops_open on line_stops(line_no) where resumed_at is null;
create index line_stops_time on line_stops(stopped_at);

-- Lần dừng chỉ được ghi giờ chạy lại một lần; không sửa nội dung, không xóa.
create function fn_line_stops_guard() returns trigger language plpgsql as $$
begin
  if tg_op = 'DELETE' then raise exception 'Lịch sử dừng chuyền không được xóa'; end if;
  if old.resumed_at is not null or new.resumed_at is null or (new.id, new.line_no, new.plan_day, new.shift_no, new.reason, new.note, new.stopped_by, new.stopped_at, new.request_id)
     is distinct from (old.id, old.line_no, old.plan_day, old.shift_no, old.reason, old.note, old.stopped_by, old.stopped_at, old.request_id) then
    raise exception 'Lịch sử dừng chuyền không được sửa (chỉ ghi giờ chạy lại một lần)'; end if;
  return new;
end $$;
create trigger t_line_stops_guard before update or delete on line_stops for each row execute function fn_line_stops_guard();
create trigger t_line_stops_truncate before truncate on line_stops for each statement execute function fn_immutable();

-- Giờ chạy kế hoạch của line trong ca (mặc định cả ca 12 giờ). Gắn với ngày/ca/line nên giữ khi kế hoạch đổi phiên bản.
create table production_line_hours(
  plan_day date not null, shift_no smallint not null check (shift_no in (1, 2)), line_no int not null check (line_no between 1 and 99),
  hours numeric(4, 2) not null check (hours >= 0 and hours <= 12), set_by int not null references users(id), set_at timestamptz not null default now(),
  primary key (plan_day, shift_no, line_no));

create function fn_line_stop(p_actor int, p_line int, p_reason text, p_note text, p_request uuid) returns json language plpgsql as $$
declare s line_stops; v_note text := nullif(left(trim(coalesce(p_note, '')), 300), ''); cur record;
begin
  perform fn_require(p_actor, 'line.stop');
  select * into s from line_stops where request_id = p_request;
  if s.id is not null then
    if s.stopped_by <> p_actor then raise exception 'Mã yêu cầu đã được dùng'; end if;
    return json_build_object('id', s.id, 'repeat', true);
  end if;
  if p_line is null or p_line not between 1 and 99 then raise exception 'Số line không hợp lệ'; end if;
  if p_reason is null or p_reason not in ('MAY_HU','NGUYEN_LIEU','DIEN','CHAT_LUONG','KHAC') then raise exception 'Chọn lý do dừng chuyền'; end if;
  if p_reason = 'KHAC' and v_note is null then raise exception 'Lý do "Khác" thì phải ghi rõ'; end if;
  perform pg_advisory_xact_lock(hashtext('line_stop:' || p_line));
  select * into s from line_stops where line_no = p_line and resumed_at is null;
  if s.id is not null then
    raise exception 'Line % đang dừng từ % (%), bấm Chạy lại trước khi báo dừng mới', p_line, to_char(s.stopped_at at time zone 'Asia/Ho_Chi_Minh', 'HH24:MI DD/MM'), s.reason; end if;
  select * into cur from fn_plan_current();
  insert into line_stops(line_no, plan_day, shift_no, reason, note, stopped_by, request_id)
  values (p_line, cur.plan_day, cur.shift_no, p_reason, v_note, p_actor, p_request) returning * into s;
  perform fn_audit(p_actor, 'LINE_STOP', 'line ' || p_line, jsonb_build_object('id', s.id, 'day', cur.plan_day, 'no', cur.shift_no, 'reason', p_reason, 'note', v_note));
  return json_build_object('id', s.id, 'repeat', false);
end $$;

create function fn_line_resume(p_actor int, p_id bigint, p_note text) returns json language plpgsql as $$
declare s line_stops; v_note text := nullif(left(trim(coalesce(p_note, '')), 300), '');
begin
  perform fn_require(p_actor, 'line.stop');
  select * into s from line_stops where id = p_id for update;
  if s.id is null then raise exception 'Không có lần dừng chuyền này'; end if;
  if s.resumed_at is not null then return json_build_object('id', s.id, 'repeat', true, 'minutes', round(extract(epoch from s.resumed_at - s.stopped_at) / 60)); end if;
  update line_stops set resumed_at = now(), resumed_by = p_actor, resume_note = v_note where id = p_id returning * into s;
  perform fn_audit(p_actor, 'LINE_RESUME', 'line ' || s.line_no, jsonb_build_object('id', s.id, 'minutes', round(extract(epoch from s.resumed_at - s.stopped_at) / 60), 'note', v_note));
  return json_build_object('id', s.id, 'repeat', false, 'minutes', round(extract(epoch from s.resumed_at - s.stopped_at) / 60));
end $$;

-- Đặt giờ chạy kế hoạch của line; p_hours null = về mặc định cả ca.
create function fn_line_hours(p_actor int, p_day date, p_no int, p_line int, p_hours numeric) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'plan.manage');
  if p_no not in (1, 2) then raise exception 'Ca phải là 1 hoặc 2'; end if;
  if p_line is null or p_line not between 1 and 99 then raise exception 'Số line không hợp lệ'; end if;
  if p_hours is not null and (p_hours < 0 or p_hours > 12) then raise exception 'Giờ chạy phải từ 0 đến 12 giờ'; end if;
  if p_hours is null then delete from production_line_hours where plan_day = p_day and shift_no = p_no and line_no = p_line;
  else insert into production_line_hours(plan_day, shift_no, line_no, hours, set_by) values (p_day, p_no, p_line, round(p_hours, 2), p_actor)
    on conflict (plan_day, shift_no, line_no) do update set hours = excluded.hours, set_by = excluded.set_by, set_at = now(); end if;
  perform fn_audit(p_actor, 'LINE_HOURS', to_char(p_day, 'YYYY-MM-DD') || ' ca ' || p_no || ' line ' || p_line, jsonb_build_object('hours', p_hours));
  return json_build_object('line', p_line, 'hours', p_hours);
end $$;

create function fn_stop_json(s line_stops) returns json language sql stable as $$
  select json_build_object('id', s.id, 'line', s.line_no, 'day', s.plan_day, 'no', s.shift_no, 'reason', s.reason, 'note', s.note,
    'stopped_by', (select name from users where id = s.stopped_by), 'stopped_at', s.stopped_at,
    'resumed_by', (select name from users where id = s.resumed_by), 'resumed_at', s.resumed_at, 'resume_note', s.resume_note) $$;

-- Bảng của ca: thêm giờ chạy line, các lần dừng trong ca, các line đang dừng (mọi ca, để báo động).
create or replace function fn_plan_board(p_actor int, p_day date, p_no int) returns json language plpgsql stable as $$
declare v_id bigint; w record; v_a timestamptz; v_b timestamptz; v_now timestamptz := now(); v_cut timestamptz;
begin
  perform fn_require(p_actor, 'plan.view');
  if p_no not in (1, 2) then raise exception 'Ca phải là 1 hoặc 2'; end if;
  select id into v_id from production_plans where plan_day = p_day and shift_no = p_no and status = 'PUBLISHED';
  select * into w from fn_plan_window(p_day, p_no);
  v_a := w.starts_at at time zone 'Asia/Ho_Chi_Minh'; v_b := w.ends_at at time zone 'Asia/Ho_Chi_Minh';
  v_cut := least(greatest(v_now, v_a), v_b);
  return json_build_object(
    'can', json_build_object('manage', fn_has(p_actor, 'plan.manage'), 'report', fn_has(p_actor, 'output.report'), 'stop', fn_has(p_actor, 'line.stop')),
    'day', p_day, 'no', p_no, 'starts_at', w.starts_at, 'ends_at', w.ends_at, 'now', v_now at time zone 'Asia/Ho_Chi_Minh',
    'elapsed_min', floor(extract(epoch from v_cut - v_a) / 60)::int,
    'plan', case when v_id is null then null else fn_plan_json(v_id) end,
    'drafts', (select coalesce(json_agg(json_build_object('id', id, 'version', version, 'uploaded_at', uploaded_at) order by version desc), '[]')
      from production_plans where plan_day = p_day and shift_no = p_no and status = 'DRAFT'),
    'reported', (select coalesce(json_agg(json_build_object('sku', sku_code, 'line', line_no, 'qty', q) order by sku_code, line_no), '[]') from
      (select sku_code, line_no, sum(qty)::int q from production_outputs where plan_day = p_day and shift_no = p_no group by sku_code, line_no having sum(qty) <> 0) x),
    'received', (select coalesce(json_agg(json_build_object('sku', sku_code, 'qty', q) order by sku_code), '[]') from
      (select sku_code, sum(qty)::int q from stock_ops where kind = 'RECEIVE' and source = 'FACTORY' and at >= v_a and at < v_b group by sku_code) x),
    'hours', (select coalesce(json_agg(json_build_object('line', line_no, 'hours', hours) order by line_no), '[]') from production_line_hours where plan_day = p_day and shift_no = p_no),
    -- Phút dừng của từng line nằm trong ca, tính đến hiện tại.
    'down', (select coalesce(json_agg(json_build_object('line', line_no, 'min', m) order by line_no), '[]') from
      (select line_no, floor(sum(extract(epoch from least(coalesce(resumed_at, v_now), v_cut) - greatest(stopped_at, v_a))) / 60)::int m
       from line_stops where stopped_at < v_cut and coalesce(resumed_at, v_now) > v_a group by line_no) x),
    'stops', (select coalesce(json_agg(fn_stop_json(s) order by s.stopped_at desc), '[]') from line_stops s where s.stopped_at < v_b and coalesce(s.resumed_at, v_now) > v_a),
    'open', (select coalesce(json_agg(fn_stop_json(s) order by s.stopped_at), '[]') from line_stops s where s.resumed_at is null));
end $$;
