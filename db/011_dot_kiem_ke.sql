-- Đợt kiểm kê: chọn dãy, phân công người đếm, theo dõi tiến độ, đếm lại ô lệch, báo cáo chênh lệch.
insert into role_permissions
select r, 'stocktake.manage' from unnest(array['ADMIN','KEEPER','LEAD']) r;

create sequence stocktake_no_seq;
create table stocktakes(
  id serial primary key, doc_no text not null unique, wh text not null references warehouses(code),
  name text not null check (length(name) between 1 and 120),
  status text not null default 'OPEN' check (status in ('OPEN','CLOSED')),
  created_by int not null references users(id), created_at timestamptz not null default now(),
  closed_by int references users(id), closed_at timestamptz, close_note text);
create index on stocktakes(wh, id desc);
create table stocktake_lanes(
  stocktake_id int not null references stocktakes(id), wh text not null, lane_code text not null,
  assignee_id int references users(id), primary key (stocktake_id, lane_code),
  foreign key (wh, lane_code) references lanes(wh, code));
create index on stocktake_lanes(wh, lane_code);

-- Phiếu đếm thuộc đợt nào; opening = ô chưa từng có tồn trên hệ thống (đếm đầu kỳ, không tính độ chính xác).
alter table lane_counts add column stocktake_id int references stocktakes(id), add column opening boolean not null default false;
create index lane_counts_stocktake on lane_counts(stocktake_id, lane_code, id) where stocktake_id is not null;
-- Chụp tồn hệ thống của ô lúc gửi phiếu: sau khi duyệt tồn bị thay bằng số đếm nên phải giữ lại để báo cáo.
create table count_system_lines(
  count_id bigint not null references lane_counts(id), depth_no int not null, sku_code text not null, lot_code text not null, qty int not null,
  primary key (count_id, depth_no, sku_code, lot_code));

create function fn_tg_count_stocktake() returns trigger language plpgsql as $$
declare s record;
begin
  select t.id, t.doc_no, l.assignee_id into s from stocktake_lanes l join stocktakes t on t.id = l.stocktake_id
    where l.wh = new.wh and l.lane_code = new.lane_code and t.status = 'OPEN' for share of t;
  if not found then return new; end if;
  if new.kind = 'EDIT' then raise exception 'Ô % đang trong đợt kiểm kê %: dùng đếm mù, không sửa tồn trực tiếp', new.lane_code, s.doc_no; end if;
  if s.assignee_id is not null and s.assignee_id <> new.counted_by and not fn_has(new.counted_by, 'count.approve') then
    raise exception 'Ô % trong đợt % đã giao cho %', new.lane_code, s.doc_no, (select name from users where id = s.assignee_id); end if;
  new.stocktake_id := s.id;
  new.opening := fn_lane_rev(new.wh, new.lane_code) = 0 and not exists (select 1 from lane_counts where wh = new.wh and lane_code = new.lane_code and status = 'APPROVED');
  return new;
end $$;
create trigger t_count_stocktake before insert on lane_counts for each row execute function fn_tg_count_stocktake();

create function fn_tg_count_snapshot() returns trigger language plpgsql as $$
begin
  if new.stocktake_id is not null then
    insert into count_system_lines
    select new.id, b.depth_no, s.sku_code, s.lot_code, s.qty from stock s join bins b on b.wh = s.wh and b.code = s.bin_code
    where b.wh = new.wh and b.lane_code = new.lane_code;
  end if;
  return null;
end $$;
create trigger t_count_snapshot after insert on lane_counts for each row execute function fn_tg_count_snapshot();

-- Đếm mù: người đếm không nhập NSX thì giữ NSX/HSD đang có của đúng mã + lô trong ô; trước đây duyệt phiếu sẽ xóa mất ngày.
create function fn_tg_count_keep_dates() returns trigger language plpgsql as $$
begin
  if new.mfg_date is null and new.exp_date is null then
    select s.mfg_date, s.exp_date into new.mfg_date, new.exp_date
    from lane_counts c join bins b on b.wh = c.wh and b.lane_code = c.lane_code join stock s on s.wh = b.wh and s.bin_code = b.code
    where c.id = new.count_id and c.kind = 'COUNT' and s.sku_code = new.sku_code and s.lot_code = new.lot_code
    order by (b.depth_no = new.depth_no) desc limit 1;
  end if;
  return new;
end $$;
create trigger t_count_keep_dates before insert on lane_count_lines for each row execute function fn_tg_count_keep_dates();

create function fn_count_diff(p_count bigint) returns table(depth_no int, sku_code text, lot_code text, system_qty int, count_qty int) language sql stable as $$
  select coalesce(n.depth_no, s.depth_no), coalesce(n.sku_code, s.sku_code), coalesce(n.lot_code, s.lot_code), coalesce(s.qty, 0), coalesce(n.qty, 0)
  from (select * from lane_count_lines where count_id = p_count) n
  full join (select * from count_system_lines where count_id = p_count) s using (depth_no, sku_code, lot_code)
  where coalesce(s.qty, 0) <> coalesce(n.qty, 0) $$;

-- Trạng thái từng ô trong đợt, lấy theo phiếu đếm mới nhất.
create view v_stocktake_lanes as
select l.stocktake_id, l.wh, l.lane_code, a.rack, a.zone, l.assignee_id, c.id as count_id, c.doc_no, c.counted_by, c.counted_at, c.decided_by, c.note, c.opening,
  case c.status when 'SUBMITTED' then 'PENDING' when 'APPROVED' then 'DONE' when 'REJECTED' then 'RECOUNT' else 'TODO' end as state,
  case when c.id is not null then exists (select 1 from fn_count_diff(c.id)) end as diff,
  (select count(*) from lane_counts x where x.stocktake_id = l.stocktake_id and x.lane_code = l.lane_code)::int as rounds
from stocktake_lanes l join lanes a on a.wh = l.wh and a.code = l.lane_code
left join lateral (select * from lane_counts x where x.stocktake_id = l.stocktake_id and x.lane_code = l.lane_code order by x.id desc limit 1) c on true;

create function fn_stocktake_summary(p_id int) returns json language sql stable as $$
  select json_build_object('lanes', count(*), 'todo', count(*) filter (where state = 'TODO'), 'recount', count(*) filter (where state = 'RECOUNT'),
    'pending', count(*) filter (where state = 'PENDING'), 'done', count(*) filter (where state = 'DONE'),
    'diff', count(*) filter (where state in ('PENDING','DONE') and diff and not opening),
    'opening', count(*) filter (where state = 'DONE' and opening),
    -- độ chính xác = ô khớp ngay lần đếm được duyệt / ô đã duyệt, bỏ ô đếm đầu kỳ
    'checked', count(*) filter (where state = 'DONE' and not opening),
    'matched', count(*) filter (where state = 'DONE' and not opening and not diff))
  from v_stocktake_lanes where stocktake_id = p_id $$;

create function fn_stocktake_create(p_actor int, p_wh text, p_name text, p_racks jsonb) returns json language plpgsql as $$
declare t stocktakes; v_racks text[]; v_bad text; v_n int;
begin
  perform fn_require(p_actor, 'stocktake.manage');
  select array_agg(distinct upper(trim(x))) into v_racks from jsonb_array_elements_text(p_racks) x;
  if v_racks is null then raise exception 'Chọn ít nhất một dãy'; end if;
  if coalesce(trim(p_name), '') = '' then raise exception 'Nhập tên đợt kiểm kê'; end if;
  perform 1 from lanes where wh = p_wh and rack = any(v_racks) order by code for update;
  if not found then raise exception 'Dãy đã chọn không có ô nào'; end if;
  select string_agg(distinct t2.doc_no, ', ') into v_bad from stocktake_lanes l join stocktakes t2 on t2.id = l.stocktake_id and t2.status = 'OPEN'
    join lanes a on a.wh = l.wh and a.code = l.lane_code where a.wh = p_wh and a.rack = any(v_racks);
  if v_bad is not null then raise exception 'Có ô đang thuộc đợt chưa chốt: %', v_bad; end if;
  select string_agg(c.lane_code, ', ' order by c.lane_code) into v_bad from lane_counts c join lanes a on a.wh = c.wh and a.code = c.lane_code
    where c.wh = p_wh and c.status = 'SUBMITTED' and a.rack = any(v_racks);
  if v_bad is not null then raise exception 'Duyệt hoặc từ chối các phiếu đang chờ trước: %', left(v_bad, 200); end if;
  insert into stocktakes(doc_no, wh, name, created_by) values (fn_doc_no('KK', nextval('stocktake_no_seq')), p_wh, trim(p_name), p_actor) returning * into t;
  insert into stocktake_lanes(stocktake_id, wh, lane_code) select t.id, a.wh, a.code from lanes a where a.wh = p_wh and a.rack = any(v_racks);
  get diagnostics v_n = row_count;
  perform fn_audit(p_actor, 'STOCKTAKE_CREATE', t.doc_no, jsonb_build_object('wh', p_wh, 'racks', v_racks, 'lanes', v_n));
  return json_build_object('id', t.id, 'docNo', t.doc_no, 'lanes', v_n);
end $$;

create function fn_stocktake_list(p_actor int, p_wh text) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'count.view');
  return json_build_object('canManage', fn_has(p_actor, 'stocktake.manage'),
    'racks', (select json_agg(x) from (select rack, zone, count(*)::int lanes from lanes where wh = p_wh group by rack, zone order by rack) x),
    'rows', (select coalesce(json_agg(x), '[]') from (
      select t.id, t.doc_no as "docNo", t.name, t.status, t.created_at as at, u.name as by, t.closed_at as "closedAt", fn_stocktake_summary(t.id) as sum
      from stocktakes t join users u on u.id = t.created_by where t.wh = p_wh order by (t.status = 'OPEN') desc, t.id desc limit 50) x));
end $$;

create function fn_stocktake_get(p_actor int, p_id int) returns json language plpgsql as $$
declare t stocktakes;
begin
  perform fn_require(p_actor, 'count.view');
  select * into t from stocktakes where id = p_id;
  if t.id is null then raise exception 'Không có đợt kiểm kê'; end if;
  return json_build_object('id', t.id, 'docNo', t.doc_no, 'wh', t.wh, 'name', t.name, 'status', t.status, 'at', t.created_at, 'by', (select name from users where id = t.created_by),
    'closedAt', t.closed_at, 'closedBy', (select name from users where id = t.closed_by), 'closeNote', t.close_note,
    'canManage', fn_has(p_actor, 'stocktake.manage'), 'canApprove', fn_has(p_actor, 'count.approve'), 'me', p_actor, 'sum', fn_stocktake_summary(t.id),
    'users', (select coalesce(json_agg(x), '[]') from (select u.id, u.name, u.emp_code as emp from users u where u.is_active and exists (select 1 from role_permissions p where p.role = u.role and p.perm = 'count.submit') order by u.name) x),
    'lanes', (select coalesce(json_agg(x), '[]') from (
      select v.lane_code as lane, v.rack, v.zone, v.assignee_id as "assigneeId", a.name as assignee, v.state, v.diff, coalesce(v.opening, false) as opening, v.rounds,
        v.count_id as "countId", v.doc_no as "docNo", v.counted_by as "byId", c.name as by, v.counted_at as at, d.name as decider, v.note,
        case when v.diff then (select json_agg(json_build_object('depth', f.depth_no, 'sku', f.sku_code, 'name', k.name, 'lot', f.lot_code, 'system', f.system_qty, 'count', f.count_qty) order by f.depth_no, f.sku_code, f.lot_code)
          from fn_count_diff(v.count_id) f join skus k on k.code = f.sku_code) end as lines
      from v_stocktake_lanes v left join users a on a.id = v.assignee_id left join users c on c.id = v.counted_by left join users d on d.id = v.decided_by
      where v.stocktake_id = t.id order by v.lane_code) x));
end $$;

create function fn_stocktake_assign(p_actor int, p_id int, p_lanes jsonb, p_user int) returns json language plpgsql as $$
declare t stocktakes; v_n int;
begin
  perform fn_require(p_actor, 'stocktake.manage');
  select * into t from stocktakes where id = p_id for update;
  if t.id is null then raise exception 'Không có đợt kiểm kê'; end if;
  if t.status <> 'OPEN' then raise exception 'Đợt % đã chốt', t.doc_no; end if;
  if p_user is not null and not exists (select 1 from users u join role_permissions p on p.role = u.role where u.id = p_user and u.is_active and p.perm = 'count.submit') then
    raise exception 'Người được giao không có quyền kiểm đếm'; end if;
  update stocktake_lanes set assignee_id = p_user where stocktake_id = t.id and lane_code in (select jsonb_array_elements_text(p_lanes));
  get diagnostics v_n = row_count;
  if v_n = 0 then raise exception 'Chọn ít nhất một ô'; end if;
  perform fn_audit(p_actor, 'STOCKTAKE_ASSIGN', t.doc_no, jsonb_build_object('user', p_user, 'lanes', v_n));
  return json_build_object('lanes', v_n);
end $$;

-- Duyệt một lượt các phiếu khớp hệ thống. Phiếu do chính người bấm đếm vẫn phải để người khác duyệt.
create function fn_stocktake_approve_matched(p_actor int, p_id int) returns json language plpgsql as $$
declare r record; v_n int := 0; v_own int := 0;
begin
  perform fn_require(p_actor, 'count.approve');
  for r in select count_id, counted_by from v_stocktake_lanes where stocktake_id = p_id and state = 'PENDING' and not diff order by lane_code loop
    if r.counted_by = p_actor then v_own := v_own + 1; else perform fn_count_decide(p_actor, r.count_id, true, null); v_n := v_n + 1; end if;
  end loop;
  return json_build_object('approved', v_n, 'own', v_own);
end $$;

create function fn_stocktake_close(p_actor int, p_id int, p_note text) returns json language plpgsql as $$
declare t stocktakes; v_pending int; v_left int;
begin
  perform fn_require(p_actor, 'count.approve');
  select * into t from stocktakes where id = p_id for update;
  if t.id is null then raise exception 'Không có đợt kiểm kê'; end if;
  if t.status <> 'OPEN' then raise exception 'Đợt % đã chốt', t.doc_no; end if;
  select count(*) filter (where state = 'PENDING'), count(*) filter (where state in ('TODO','RECOUNT')) into v_pending, v_left from v_stocktake_lanes where stocktake_id = t.id;
  if v_pending > 0 then raise exception 'Còn % ô chờ duyệt, duyệt hoặc yêu cầu đếm lại trước khi chốt', v_pending; end if;
  if v_left > 0 and coalesce(trim(p_note), '') = '' then raise exception 'Còn % ô chưa đếm xong, ghi lý do để chốt', v_left; end if;
  update stocktakes set status = 'CLOSED', closed_by = p_actor, closed_at = now(), close_note = nullif(trim(p_note), '') where id = t.id;
  perform fn_audit(p_actor, 'STOCKTAKE_CLOSE', t.doc_no, jsonb_build_object('left', v_left, 'note', p_note));
  return json_build_object('docNo', t.doc_no, 'left', v_left);
end $$;

-- Việc của người đếm: ô được giao cho mình hoặc chưa giao ai. Không trả tồn hệ thống (đếm mù).
create function fn_stocktake_tasks(p_actor int, p_wh text) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'count.submit');
  return (with f as (select t.id, t.doc_no, t.name, v.lane_code, v.assignee_id is not null as mine, v.state, v.note
      from stocktakes t join v_stocktake_lanes v on v.stocktake_id = t.id
      where t.wh = p_wh and t.status = 'OPEN' and v.state in ('TODO','RECOUNT') and (v.assignee_id = p_actor or v.assignee_id is null))
    select json_build_object('total', (select count(*) from f), 'mine', (select count(*) from f where mine),
      'rows', (select coalesce(json_agg(x), '[]') from (select doc_no as "docNo", name, lane_code as lane, mine, state = 'RECOUNT' as recount, case when state = 'RECOUNT' then note end as note
        from f order by mine desc, (state = 'RECOUNT') desc, lane_code limit 60) x)));
end $$;
