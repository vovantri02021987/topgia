-- Mọi hàm nghiệp vụ nhận p_actor và tự kiểm quyền. Lỗi nghiệp vụ dùng RAISE (P0001) với thông báo tiếng Việt.
create function fn_require(p_actor int, p_perm text) returns void language plpgsql as $$
begin
  if not exists (select 1 from users u join role_permissions p on p.role = u.role
                 where u.id = p_actor and u.is_active and not u.must_change and p.perm = p_perm) then
    raise exception 'Bạn không có quyền thực hiện thao tác này';
  end if;
end $$;
create function fn_audit(p_actor int, p_action text, p_ref text, p_data jsonb default null) returns void language sql as
$$ insert into audit_logs(actor_id, action, ref, data) values (p_actor, p_action, p_ref, p_data) $$;

-- Đăng nhập: máy chủ ứng dụng so khớp mật khẩu, DB giữ bộ đếm khóa.
create function fn_login_lookup(p_emp text) returns json language sql stable as $$
  select json_build_object('id', id, 'hash', password_hash, 'locked', coalesce(locked_until > now(), false), 'active', is_active)
  from users where emp_code = upper(trim(p_emp)) $$;
create function fn_login_result(p_id int, p_ok boolean) returns void language plpgsql as $$
begin
  if p_ok then
    update users set failed = 0, locked_until = null where id = p_id; perform fn_audit(p_id, 'LOGIN', null);
  else
    update users set failed = case when failed >= 4 then 0 else failed + 1 end,
      locked_until = case when failed >= 4 then now() + interval '15 minutes' else locked_until end where id = p_id;
  end if;
end $$;
create function fn_auth_user(p_id int) returns json language sql stable as $$
  select json_build_object('id', u.id, 'emp', u.emp_code, 'name', u.name, 'role', u.role, 'active', u.is_active, 'ver', u.session_ver,
    'must', u.must_change, 'hash', u.password_hash,
    'perms', coalesce((select json_agg(perm) from role_permissions where role = u.role), '[]'::json))
  from users u where u.id = p_id $$;
create function fn_change_password(p_actor int, p_hash text) returns json language plpgsql as $$
declare v int;
begin
  update users set password_hash = p_hash, must_change = false, session_ver = session_ver + 1 where id = p_actor and is_active returning session_ver into v;
  if v is null then raise exception 'Tài khoản không hợp lệ'; end if;
  perform fn_audit(p_actor, 'PASSWORD_CHANGE', null);
  return json_build_object('ver', v);
end $$;
create function fn_user_list(p_actor int) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'user.manage');
  return (select coalesce(json_agg(json_build_object('id', id, 'emp', emp_code, 'name', name, 'role', role, 'active', is_active, 'must', must_change) order by emp_code), '[]') from users);
end $$;
-- p_hash khác null = cấp mật khẩu dùng một lần (bắt đổi ở lần đăng nhập kế tiếp).
create function fn_user_save(p_actor int, p_emp text, p_name text, p_role text, p_active boolean, p_hash text) returns json language plpgsql as $$
declare u users; v_emp text := upper(trim(p_emp));
begin
  perform fn_require(p_actor, 'user.manage');
  select * into u from users where emp_code = v_emp for update;
  if u.id is null then
    if p_hash is null then raise exception 'Tài khoản mới phải được cấp mật khẩu'; end if;
    insert into users(emp_code, name, role, password_hash, is_active) values (v_emp, trim(p_name), p_role, p_hash, p_active) returning * into u;
  else
    if u.id = p_actor and (not p_active or p_role <> u.role or p_hash is not null) then raise exception 'Không tự khóa, đổi vai trò hoặc cấp lại mật khẩu của chính mình'; end if;
    update users set name = trim(p_name), role = p_role, is_active = p_active, password_hash = coalesce(p_hash, password_hash),
      must_change = must_change or p_hash is not null, failed = 0, locked_until = null, session_ver = session_ver + 1 where id = u.id;
  end if;
  perform fn_audit(p_actor, 'USER_SAVE', v_emp, json_build_object('role', p_role, 'active', p_active, 'reset', p_hash is not null)::jsonb);
  return json_build_object('emp', v_emp);
end $$;

create function fn_sku_import(p_actor int, p_rows jsonb) returns json language plpgsql as $$
declare r record; n int := 0;
begin
  perform fn_require(p_actor, 'sku.manage');
  for r in select * from jsonb_to_recordset(p_rows) as x(code text, name text, uom text, units_per_case int, cases_per_pallet int, shelf_life_days int) loop
    insert into skus(code, name, uom, units_per_case, cases_per_pallet, shelf_life_days)
    values (upper(trim(r.code)), trim(r.name), coalesce(nullif(trim(r.uom), ''), 'Cái'), coalesce(r.units_per_case, 1), r.cases_per_pallet, r.shelf_life_days)
    on conflict (code) do update set name = excluded.name, uom = coalesce(nullif(trim(r.uom), ''), skus.uom),
      units_per_case = coalesce(r.units_per_case, skus.units_per_case), cases_per_pallet = coalesce(r.cases_per_pallet, skus.cases_per_pallet),
      shelf_life_days = coalesce(r.shelf_life_days, skus.shelf_life_days);
    n := n + 1;
  end loop;
  perform fn_audit(p_actor, 'SKU_IMPORT', null, jsonb_build_object('count', n));
  return json_build_object('count', n);
end $$;
create function fn_sku_list(p_actor int, p_q text, p_page int) returns json language plpgsql as $$
declare q text := '%' || coalesce(trim(p_q), '') || '%';
begin
  perform fn_require(p_actor, 'sku.view');
  return json_build_object('total', (select count(*) from skus where code ilike q or name ilike q),
    'rows', (select coalesce(json_agg(s order by s.code), '[]') from (select * from skus where code ilike q or name ilike q order by code limit 100 offset (greatest(p_page, 1) - 1) * 100) s));
end $$;

-- Gán mã hàng cố định cho ô PL (sku rỗng = bỏ gán). Cả danh sách thành công hoặc không dòng nào.
create function fn_assign_slots(p_actor int, p_wh text, p_rows jsonb) returns json language plpgsql as $$
declare r record; l lanes; v_sku text; n int := 0;
begin
  perform fn_require(p_actor, 'slot.assign');
  for r in select * from jsonb_to_recordset(p_rows) as x(lane text, sku text) loop
    select * into l from lanes where wh = p_wh and code = upper(trim(r.lane)) for update;
    if l.code is null then raise exception 'Không có ô %', r.lane; end if;
    if l.zone <> 'PL' then raise exception 'Chỉ gán mã hàng cố định cho ô PL (% không phải PL)', l.code; end if;
    v_sku := nullif(upper(trim(coalesce(r.sku, ''))), '');
    if v_sku is not null and not exists (select 1 from skus where code = v_sku) then raise exception 'Không có SKU %', v_sku; end if;
    if v_sku is not null and exists (select 1 from stock s join bins b on b.wh = s.wh and b.code = s.bin_code
         where b.wh = p_wh and b.lane_code = l.code and s.sku_code <> v_sku) then
      raise exception 'Ô % đang chứa mã hàng khác, không gán được %', l.code, v_sku; end if;
    update lanes set sku_code = v_sku where wh = p_wh and code = l.code;
    perform fn_audit(p_actor, 'SLOT_ASSIGN', l.code, jsonb_build_object('from', l.sku_code, 'to', v_sku));
    n := n + 1;
  end loop;
  return json_build_object('count', n);
end $$;

create function fn_map(p_actor int, p_wh text) returns json language plpgsql as $$
declare see boolean;
begin
  perform fn_require(p_actor, 'map.view');
  see := exists (select 1 from users u join role_permissions p on p.role = u.role where u.id = p_actor and p.perm = 'stock.view');
  return (select coalesce(json_agg(json_build_object('code', l.code, 'zone', l.zone, 'rack', l.rack, 'depth', l.depth, 'sku', l.sku_code,
      'count', (select status from lane_counts c where c.wh = l.wh and c.lane_code = l.code and status <> 'REJECTED' order by (status = 'SUBMITTED') desc limit 1),
      'bins', (select json_agg(json_build_object('n', b.depth_no, 'x', b.gx, 'y', b.gy, 'p', b.near_pillar,
                 'q', case when see then (select coalesce(sum(qty), 0) from stock s where s.wh = b.wh and s.bin_code = b.code) end) order by b.depth_no)
               from bins b where b.wh = l.wh and b.lane_code = l.code)) order by l.code), '[]')
    from lanes l where l.wh = p_wh);
end $$;
create function fn_lane_stock(p_actor int, p_wh text, p_lane text) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'stock.view');
  return (select coalesce(json_agg(json_build_object('bin', s.bin_code, 'sku', s.sku_code, 'name', k.name, 'lot', s.lot_code, 'exp', s.exp_date, 'qty', s.qty, 'uom', k.uom) order by s.bin_code, s.exp_date), '[]')
    from stock s join bins b on b.wh = s.wh and b.code = s.bin_code join skus k on k.code = s.sku_code where s.wh = p_wh and b.lane_code = upper(p_lane));
end $$;
-- Thông tin ô cho người đếm: KHÔNG trả tồn hệ thống (kiểm đếm mù).
create function fn_lane_info(p_actor int, p_wh text, p_lane text) returns json language plpgsql as $$
declare l lanes; v text := upper(trim(p_lane));
begin
  perform fn_require(p_actor, 'count.submit');
  select * into l from lanes where wh = p_wh and (code = v or code = (select lane_code from bins where wh = p_wh and code = v));
  if l.code is null then raise exception 'Không có ô % trong kho %', v, p_wh; end if;
  return json_build_object('code', l.code, 'zone', l.zone, 'depth', l.depth, 'sku', l.sku_code,
    'skuName', (select name from skus where code = l.sku_code),
    'pending', exists (select 1 from lane_counts where wh = p_wh and lane_code = l.code and status = 'SUBMITTED'));
end $$;

create function fn_check_count(p_count bigint) returns void language plpgsql as $$
declare c lane_counts; l lanes;
begin
  select * into c from lane_counts where id = p_count;
  select * into l from lanes where wh = c.wh and code = c.lane_code;
  if exists (select 1 from lane_count_lines where count_id = p_count and (depth_no < 1 or depth_no > l.depth)) then
    raise exception 'Vị trí sâu phải từ 1 đến % với ô %', l.depth, l.code; end if;
  if l.zone = 'PL' then
    if l.sku_code is not null and exists (select 1 from lane_count_lines where count_id = p_count and sku_code <> l.sku_code) then
      raise exception 'Ô % chỉ được chứa mã %', l.code, l.sku_code; end if;
    if (select count(distinct sku_code) from lane_count_lines where count_id = p_count) > 1 then
      raise exception 'Mỗi ô PL chỉ chứa tối đa 1 mã hàng'; end if;
  elsif l.zone = 'PW' then
    if (select count(distinct (sku_code, lot_code)) from lane_count_lines where count_id = p_count) > 1 then
      raise exception 'Mỗi ô PW chỉ chứa 1 mã hàng và 1 lô'; end if;
    if (select count(distinct (exp_date, mfg_date)) from lane_count_lines where count_id = p_count) > 1 then
      raise exception 'Cùng một lô phải cùng NSX và HSD'; end if;
  end if;
end $$;

-- p_lines = [] nghĩa là đếm thấy ô trống.
create function fn_count_submit(p_actor int, p_wh text, p_lane text, p_lines jsonb, p_request uuid) returns json language plpgsql as $$
declare c lane_counts; l lanes; r record; k skus; v_qty bigint;
begin
  perform fn_require(p_actor, 'count.submit');
  select * into l from lanes where wh = p_wh and code = upper(trim(p_lane)) for update;
  if l.code is null then raise exception 'Không có ô %', p_lane; end if;
  select * into c from lane_counts where request_id = p_request;
  if c.id is not null then
    if c.counted_by <> p_actor or c.lane_code <> l.code then raise exception 'Mã yêu cầu đã được dùng'; end if;
    return json_build_object('id', c.id, 'docNo', c.doc_no, 'repeat', true);
  end if;
  if exists (select 1 from lane_counts where wh = p_wh and lane_code = l.code and status = 'SUBMITTED') then
    raise exception 'Ô % đang có phiếu đếm chờ duyệt', l.code; end if;
  insert into lane_counts(doc_no, wh, lane_code, counted_by, request_id)
  values ('KD-' || to_char(now() at time zone 'Asia/Ho_Chi_Minh', 'YYYYMMDD') || '-' || lpad(nextval('count_no_seq')::text, greatest(6, length(currval('count_no_seq')::text)), '0'),
          p_wh, l.code, p_actor, p_request) returning * into c;
  for r in select * from jsonb_to_recordset(p_lines) as x(depth int, sku text, lot text, mfg date, exp date, cases int, loose int) loop
    select * into k from skus where code = upper(trim(r.sku)) and is_active;
    if k.code is null then raise exception 'Không có SKU %', r.sku; end if;
    if coalesce(r.cases, 0) < 0 or coalesce(r.loose, 0) < 0 then raise exception 'Số lượng không được âm'; end if;
    v_qty := coalesce(r.cases, 0)::bigint * k.units_per_case + coalesce(r.loose, 0);
    if v_qty <= 0 or v_qty > 10000000 then raise exception 'Số lượng của % phải lớn hơn 0 và hợp lý', k.code; end if;
    if coalesce(trim(r.lot), '') = '' or r.exp is null then raise exception 'Bắt buộc nhập số lô và hạn sử dụng'; end if;
    if r.mfg is not null and r.mfg > r.exp then raise exception 'Ngày sản xuất sau hạn sử dụng'; end if;
    if exists (select 1 from lane_count_lines where count_id = c.id and depth_no = r.depth and sku_code = k.code and lot_code = upper(trim(r.lot))) then
      raise exception 'Trùng dòng: vị trí sâu %, mã %, lô %', r.depth, k.code, r.lot; end if;
    insert into lane_count_lines(count_id, depth_no, sku_code, lot_code, mfg_date, exp_date, qty)
    values (c.id, r.depth, k.code, upper(trim(r.lot)), r.mfg, r.exp, v_qty);
  end loop;
  perform fn_check_count(c.id);
  perform fn_audit(p_actor, 'COUNT_SUBMIT', c.doc_no, jsonb_build_object('lane', l.code, 'lines', jsonb_array_length(p_lines)));
  return json_build_object('id', c.id, 'docNo', c.doc_no, 'repeat', false);
end $$;

create function fn_count_list(p_actor int, p_wh text, p_status text, p_page int) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'count.view');
  return json_build_object(
    'total', (select count(*) from lane_counts where wh = p_wh and status = p_status),
    'rows', (select coalesce(json_agg(x), '[]') from (
      select c.id, c.doc_no as "docNo", c.lane_code as lane, c.status, c.counted_at as at, c.counted_by as "byId", u.name as by, d.name as decider, c.note,
        (select coalesce(json_agg(json_build_object('depth', n.depth_no, 'sku', n.sku_code, 'lot', n.lot_code, 'exp', n.exp_date, 'qty', n.qty) order by n.depth_no), '[]') from lane_count_lines n where n.count_id = c.id) as lines,
        (select coalesce(sum(s.qty), 0) from stock s join bins b on b.wh = s.wh and b.code = s.bin_code where b.wh = c.wh and b.lane_code = c.lane_code) as "systemQty",
        (select coalesce(sum(qty), 0) from lane_count_lines n where n.count_id = c.id) as "countQty"
      from lane_counts c join users u on u.id = c.counted_by left join users d on d.id = c.decided_by
      where c.wh = p_wh and c.status = p_status order by c.counted_at desc limit 50 offset (greatest(p_page, 1) - 1) * 50) x));
end $$;

-- Duyệt: tồn của ô được thay bằng số đếm; mỗi thay đổi ghi một dòng sổ.
create function fn_count_decide(p_actor int, p_id bigint, p_approve boolean, p_note text) returns json language plpgsql as $$
declare c lane_counts; r record; v_type text; v_changes int := 0;
begin
  perform fn_require(p_actor, 'count.approve');
  select * into c from lane_counts where id = p_id;
  if c.id is null then raise exception 'Không có phiếu đếm'; end if;
  perform 1 from lanes where wh = c.wh and code = c.lane_code for update;
  select * into c from lane_counts where id = p_id for update;
  if c.status <> 'SUBMITTED' then raise exception 'Phiếu % đã được xử lý', c.doc_no; end if;
  if c.counted_by = p_actor then raise exception 'Người đếm không được tự duyệt phiếu của mình'; end if;
  if not p_approve then
    if coalesce(trim(p_note), '') = '' then raise exception 'Từ chối phải ghi lý do'; end if;
  else
    perform fn_check_count(c.id);
    v_type := case when exists (select 1 from lane_counts where wh = c.wh and lane_code = c.lane_code and status = 'APPROVED') then 'COUNT_ADJ' else 'OPENING' end;
    for r in
      with old as (select s.bin_code, s.sku_code, s.lot_code, s.qty from stock s join bins b on b.wh = s.wh and b.code = s.bin_code where b.wh = c.wh and b.lane_code = c.lane_code),
      new as (select b.code as bin_code, n.sku_code, n.lot_code, n.qty, n.mfg_date, n.exp_date from lane_count_lines n
              join bins b on b.wh = c.wh and b.lane_code = c.lane_code and b.depth_no = n.depth_no where n.count_id = c.id)
      select coalesce(new.bin_code, old.bin_code) bin, coalesce(new.sku_code, old.sku_code) sku, coalesce(new.lot_code, old.lot_code) lot,
             coalesce(old.qty, 0) q0, coalesce(new.qty, 0) q1, new.mfg_date, new.exp_date
      from new full join old using (bin_code, sku_code, lot_code)
    loop
      if r.q1 = 0 then delete from stock where wh = c.wh and bin_code = r.bin and sku_code = r.sku and lot_code = r.lot;
      else insert into stock values (c.wh, r.bin, r.sku, r.lot, r.mfg_date, r.exp_date, r.q1)
        on conflict (wh, bin_code, sku_code, lot_code) do update set qty = excluded.qty, mfg_date = excluded.mfg_date, exp_date = excluded.exp_date;
      end if;
      if r.q1 <> r.q0 then
        insert into stock_movements(type, wh, bin_code, sku_code, lot_code, qty_change, qty_after, doc_ref, actor_id)
        values (v_type, c.wh, r.bin, r.sku, r.lot, r.q1 - r.q0, r.q1, c.doc_no, p_actor);
        v_changes := v_changes + 1;
      end if;
    end loop;
  end if;
  update lane_counts set status = case when p_approve then 'APPROVED' else 'REJECTED' end, decided_by = p_actor, decided_at = now(), note = nullif(trim(p_note), '') where id = c.id;
  perform fn_audit(p_actor, case when p_approve then 'COUNT_APPROVE' else 'COUNT_REJECT' end, c.doc_no, jsonb_build_object('changes', v_changes, 'note', p_note));
  return json_build_object('docNo', c.doc_no, 'changes', v_changes);
end $$;

create function fn_stock_list(p_actor int, p_wh text, p_q text, p_page int, p_size int) returns json language plpgsql as $$
declare q text := '%' || coalesce(trim(p_q), '') || '%';
begin
  perform fn_require(p_actor, 'stock.view');
  return (with f as (select s.bin_code as bin, s.sku_code as sku, k.name, s.lot_code as lot, s.mfg_date as mfg, s.exp_date as exp, s.qty, k.uom,
      s.exp_date - (now() at time zone 'Asia/Ho_Chi_Minh')::date as days
    from stock s join skus k on k.code = s.sku_code where s.wh = p_wh and (s.bin_code ilike q or s.sku_code ilike q or k.name ilike q or s.lot_code ilike q))
    select json_build_object('total', (select count(*) from f), 'qty', (select coalesce(sum(qty), 0) from f),
      'rows', (select coalesce(json_agg(x), '[]') from (select * from f order by sku, exp, bin limit least(p_size, 20000) offset (greatest(p_page, 1) - 1) * p_size) x)));
end $$;
create function fn_overview(p_actor int, p_wh text) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'map.view');
  return json_build_object(
    'zones', (select json_agg(x order by zone) from (select l.zone, count(*) as lanes, sum(l.depth) as bins, count(l.sku_code) as assigned,
        count(*) filter (where exists (select 1 from lane_counts c where c.wh = l.wh and c.lane_code = l.code and c.status = 'APPROVED')) as counted,
        count(*) filter (where exists (select 1 from lane_counts c where c.wh = l.wh and c.lane_code = l.code and c.status = 'SUBMITTED')) as pending
      from lanes l where l.wh = p_wh group by l.zone) x),
    'skus', (select count(*) from skus));
end $$;
create function fn_labels(p_actor int, p_wh text, p_rack text) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'label.print');
  perform fn_audit(p_actor, 'LABEL_PRINT', p_rack);
  return (select coalesce(json_agg(json_build_object('code', l.code, 'depth', l.depth, 'sku', l.sku_code, 'name', k.name) order by l.code), '[]')
    from lanes l left join skus k on k.code = l.sku_code where l.wh = p_wh and l.rack = p_rack);
end $$;
create function fn_audit_list(p_actor int, p_page int) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'audit.view');
  return json_build_object('total', (select count(*) from audit_logs), 'rows', (select coalesce(json_agg(x), '[]') from
    (select a.id, a.at, u.name as by, a.action, a.ref, a.data from audit_logs a left join users u on u.id = a.actor_id order by a.id desc limit 100 offset (greatest(p_page, 1) - 1) * 100) x));
end $$;

create function fn_check_invariants() returns json language sql stable as $$
  select json_build_object(
    'so_khac_ton', (select count(*) from (select coalesce(s.wh, m.wh) from stock s full join
        (select wh, bin_code, sku_code, lot_code, sum(qty_change) q from stock_movements group by 1,2,3,4) m using (wh, bin_code, sku_code, lot_code)
        where coalesce(s.qty, 0) <> coalesce(m.q, 0)) t),
    'pl_nhieu_ma', (select count(*) from (select b.wh, b.lane_code from stock s join bins b on b.wh = s.wh and b.code = s.bin_code join lanes l on l.wh = b.wh and l.code = b.lane_code
        where l.zone = 'PL' group by 1,2 having count(distinct s.sku_code) > 1) t),
    'pl_sai_ma_gan', (select count(*) from stock s join bins b on b.wh = s.wh and b.code = s.bin_code join lanes l on l.wh = b.wh and l.code = b.lane_code where l.sku_code is not null and s.sku_code <> l.sku_code),
    'pw_nhieu_lo', (select count(*) from (select b.wh, b.lane_code from stock s join bins b on b.wh = s.wh and b.code = s.bin_code join lanes l on l.wh = b.wh and l.code = b.lane_code
        where l.zone = 'PW' group by 1,2 having count(distinct (s.sku_code, s.lot_code)) > 1) t),
    'lane_sai_do_sau', (select count(*) from lanes l where l.depth <> (select count(*) from bins b where b.wh = l.wh and b.lane_code = l.code)))
$$;
