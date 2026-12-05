-- Cập nhật dữ liệu vị trí lưu kho: chuyển vị trí / châm hàng, cất hàng mới nhập, sửa thông tin ô, sửa tồn ô, thẻ kho.
insert into role_permissions
select r, p from (values
 ('ADMIN','stock.move stock.receive lane.lock lane.edit'),
 ('KEEPER','stock.move stock.receive lane.lock lane.edit'),
 ('LEAD','stock.move stock.receive lane.lock'),
 ('STAFF','stock.move stock.receive')) v(r, ps), unnest(string_to_array(ps, ' ')) p;

-- Ô bị khóa (hỏng nền, hỏng kệ…): không nhận thêm hàng; vẫn lấy ra và kiểm đếm được.
alter table lanes add column locked_note text check (length(locked_note) between 1 and 200);
-- COUNT = đếm mù; EDIT = người xem được tồn sửa trực tiếp trên số hệ thống. Cả hai đều phải được người khác duyệt.
alter table lane_counts add column kind text not null default 'COUNT' check (kind in ('COUNT','EDIT'));
alter table stock_movements drop constraint stock_movements_type_check;
alter table stock_movements add constraint stock_movements_type_check check (type in ('OPENING','COUNT_ADJ','MOVE_OUT','MOVE_IN','RECEIVE'));
create index stock_movements_sku on stock_movements(wh, sku_code, id desc);

-- Chứng từ chuyển vị trí (CV) và cất hàng mới nhập (NH). request_id chống bấm gửi hai lần.
create sequence op_no_seq;
create table stock_ops(
  id bigserial primary key, doc_no text not null unique, kind text not null check (kind in ('MOVE','RECEIVE')),
  wh text not null references warehouses(code), from_bin text, to_bin text not null, sku_code text not null references skus(code), lot_code text not null,
  mfg_date date, exp_date date not null, qty int not null check (qty > 0),
  source text check (source in ('FACTORY','OEM')), ref text, request_id uuid not null unique, actor_id int not null references users(id), at timestamptz not null default now(),
  check ((kind = 'MOVE') = (from_bin is not null)), check ((kind = 'RECEIVE') = (source is not null)));
create index on stock_ops(wh, at desc);
create trigger t_ops_immutable before update or delete or truncate on stock_ops for each statement execute function fn_immutable();

create function fn_has(p_actor int, p_perm text) returns boolean language sql stable as $$
  select exists (select 1 from users u join role_permissions p on p.role = u.role where u.id = p_actor and u.is_active and not u.must_change and p.perm = p_perm) $$;
create function fn_today() returns date language sql stable as $$ select (now() at time zone 'Asia/Ho_Chi_Minh')::date $$;
create function fn_doc_no(p_prefix text, p_seq bigint) returns text language sql stable as $$
  select p_prefix || '-' || to_char(fn_today(), 'YYYYMMDD') || '-' || lpad(p_seq::text, greatest(6, length(p_seq::text)), '0') $$;
-- Nhận mã ô hoặc mã vị trí sâu.
create function fn_find_lane(p_wh text, p_code text) returns lanes language plpgsql stable as $$
declare l lanes; v text := upper(trim(p_code));
begin
  select * into l from lanes where wh = p_wh and (code = v or code = (select lane_code from bins where wh = p_wh and code = v));
  if l.code is null then raise exception 'Không có ô % trong kho %', v, p_wh; end if;
  return l;
end $$;
-- Mốc biến động tồn của ô: đổi nghĩa là trong lúc đang đếm đã có người chuyển/cất hàng vào ô.
create function fn_lane_rev(p_wh text, p_lane text) returns bigint language sql stable as $$
  select coalesce(max(m.id), 0) from stock_movements m join bins b on b.wh = m.wh and b.code = m.bin_code where b.wh = p_wh and b.lane_code = p_lane $$;
create function fn_lane_pending(p_wh text, p_lane text) returns boolean language sql stable as $$
  select exists (select 1 from lane_counts where wh = p_wh and lane_code = p_lane and status = 'SUBMITTED') $$;

-- Quy tắc xếp hàng của một ô sau khi nhận thêm hàng. Vi phạm thì cả giao dịch bị hủy.
create function fn_check_lane(p_wh text, p_lane text) returns void language plpgsql as $$
declare l lanes; n_sku int; n_lot int; n_date int; v_other text;
begin
  select * into l from lanes where wh = p_wh and code = p_lane;
  select count(distinct s.sku_code), count(distinct (s.sku_code, s.lot_code)), count(distinct (s.exp_date, s.mfg_date)), min(s.sku_code) filter (where s.sku_code is distinct from l.sku_code)
    into n_sku, n_lot, n_date, v_other from stock s join bins b on b.wh = s.wh and b.code = s.bin_code where b.wh = p_wh and b.lane_code = p_lane;
  if l.zone = 'PL' then
    if l.sku_code is not null and v_other is not null then raise exception 'Ô % chỉ được chứa mã %', l.code, l.sku_code; end if;
    if n_sku > 1 then raise exception 'Mỗi ô PL chỉ chứa tối đa 1 mã hàng (ô % đang có mã khác)', l.code; end if;
  elsif l.zone = 'PW' then
    if n_lot > 1 then raise exception 'Mỗi ô PW chỉ chứa 1 mã hàng và 1 lô (ô % đang có hàng khác)', l.code; end if;
    if n_date > 1 then raise exception 'Cùng một lô phải cùng NSX và HSD'; end if;
  end if;
end $$;

-- Cộng/trừ tồn một vị trí và ghi sổ trong cùng giao dịch. Chỉ gọi từ hàm nghiệp vụ đã khóa ô.
create function fn_post(p_type text, p_wh text, p_bin text, p_sku text, p_lot text, p_mfg date, p_exp date, p_change int, p_doc text, p_actor int) returns void language plpgsql as $$
declare s stock; v_after bigint;
begin
  select * into s from stock where wh = p_wh and bin_code = p_bin and sku_code = p_sku and lot_code = p_lot for update;
  v_after := coalesce(s.qty, 0)::bigint + p_change;
  if v_after < 0 then raise exception 'Không đủ hàng tại vị trí %', p_bin; end if;
  if v_after > 10000000 then raise exception 'Số lượng tại vị trí % vượt mức hợp lý', p_bin; end if;
  if p_change > 0 and s.qty is not null and (s.exp_date <> p_exp or (s.mfg_date is not null and p_mfg is not null and s.mfg_date <> p_mfg)) then
    raise exception 'Lô % tại % đang ghi NSX/HSD khác', p_lot, p_bin; end if;
  if v_after = 0 then delete from stock where wh = p_wh and bin_code = p_bin and sku_code = p_sku and lot_code = p_lot;
  elsif s.qty is null then insert into stock values (p_wh, p_bin, p_sku, p_lot, p_mfg, p_exp, v_after);
  else update stock set qty = v_after, mfg_date = coalesce(mfg_date, p_mfg) where wh = p_wh and bin_code = p_bin and sku_code = p_sku and lot_code = p_lot;
  end if;
  insert into stock_movements(type, wh, bin_code, sku_code, lot_code, qty_change, qty_after, doc_ref, actor_id)
  values (p_type, p_wh, p_bin, p_sku, p_lot, p_change, v_after, p_doc, p_actor);
end $$;

-- Nội dung một ô cho thao tác chuyển/cất/sửa. Số lượng CHỈ trả cho người có quyền xem tồn (giữ kiểm đếm mù).
create function fn_lane_items(p_actor int, p_wh text, p_lane text) returns json language plpgsql as $$
declare l lanes; see boolean;
begin
  perform fn_require(p_actor, 'map.view');
  l := fn_find_lane(p_wh, p_lane);
  see := fn_has(p_actor, 'stock.view');
  return json_build_object('code', l.code, 'zone', l.zone, 'depth', l.depth, 'sku', l.sku_code, 'skuName', (select name from skus where code = l.sku_code),
    'locked', l.locked_note, 'pending', fn_lane_pending(p_wh, l.code),
    'can', json_build_object('qty', see, 'count', fn_has(p_actor, 'count.submit'), 'move', fn_has(p_actor, 'stock.move'), 'receive', fn_has(p_actor, 'stock.receive'),
      'assign', fn_has(p_actor, 'slot.assign'), 'lock', fn_has(p_actor, 'lane.lock'), 'edit', fn_has(p_actor, 'lane.edit'), 'release', fn_has(p_actor, 'count.approve')),
    'pillars', (select coalesce(json_agg(depth_no order by depth_no) filter (where near_pillar), '[]') from bins where wh = p_wh and lane_code = l.code),
    'items', (select coalesce(json_agg(json_build_object('depth', b.depth_no, 'bin', b.code, 'sku', s.sku_code, 'name', k.name, 'lot', s.lot_code, 'mfg', s.mfg_date, 'exp', s.exp_date,
        'upc', k.units_per_case, 'uom', k.uom, 'qty', case when see then s.qty end) order by b.depth_no, s.exp_date, s.sku_code), '[]')
      from stock s join bins b on b.wh = s.wh and b.code = s.bin_code join skus k on k.code = s.sku_code where b.wh = p_wh and b.lane_code = l.code));
end $$;

create function fn_sku_get(p_actor int, p_code text) returns json language plpgsql as $$
declare k skus;
begin
  perform fn_require(p_actor, 'stock.receive');
  select * into k from skus where code = upper(trim(p_code)) and is_active;
  if k.code is null then raise exception 'Không có SKU %', upper(trim(p_code)); end if;
  return json_build_object('code', k.code, 'name', k.name, 'upc', k.units_per_case, 'uom', k.uom, 'shelfLife', k.shelf_life_days);
end $$;

-- Gợi ý ô nhận hàng: ô PL gán đúng mã, ô PW đang chứa đúng mã + lô còn chỗ, rồi vài ô PW trống. Không trả số lượng.
create function fn_slot_suggest(p_actor int, p_wh text, p_sku text, p_lot text) returns json language plpgsql as $$
declare v_sku text := upper(trim(p_sku)); v_lot text := upper(trim(coalesce(p_lot, '')));
begin
  if not (fn_has(p_actor, 'stock.move') or fn_has(p_actor, 'stock.receive')) then raise exception 'Bạn không có quyền thực hiện thao tác này'; end if;
  return (with l as (
      select l.code, l.zone, l.depth, l.sku_code,
        (select count(distinct b.depth_no) from bins b join stock s on s.wh = b.wh and s.bin_code = b.code where b.wh = l.wh and b.lane_code = l.code) used,
        exists (select 1 from bins b join stock s on s.wh = b.wh and s.bin_code = b.code where b.wh = l.wh and b.lane_code = l.code and s.sku_code = v_sku and s.lot_code = v_lot) same
      from lanes l where l.wh = p_wh and l.zone in ('PL','PW') and l.locked_note is null and not fn_lane_pending(l.wh, l.code))
    select coalesce(json_agg(json_build_object('code', code, 'why', why, 'free', depth - used) order by ord, code), '[]') from (
      (select code, depth, used, 1 ord, 'Ô lấy hàng gán mã này' why from l where zone = 'PL' and sku_code = v_sku order by code limit 4)
      union all (select code, depth, used, 2, 'Đang chứa cùng lô, còn chỗ' from l where zone = 'PW' and same and used < depth order by depth - used, code limit 4)
      union all (select code, depth, used, 3, 'Ô lưu trữ đang trống' from l where zone = 'PW' and used = 0 order by code limit 4)) x);
end $$;

-- Chuyển vị trí / châm hàng trong một kho. p_all = chuyển hết số đang có của mã + lô tại vị trí đi.
create function fn_move(p_actor int, p_wh text, p_from_bin text, p_sku text, p_lot text, p_to_lane text, p_to_depth int, p_cases int, p_loose int, p_all boolean, p_request uuid) returns json language plpgsql as $$
declare o stock_ops; a lanes; z lanes; fb bins; tb bins; s stock; k skus; v_qty bigint; v_sku text := upper(trim(p_sku)); v_lot text := upper(trim(p_lot)); v_fefo json;
begin
  perform fn_require(p_actor, 'stock.move');
  select * into fb from bins where wh = p_wh and code = upper(trim(p_from_bin));
  if fb.code is null then raise exception 'Không có vị trí % trong kho %', p_from_bin, p_wh; end if;
  z := fn_find_lane(p_wh, p_to_lane);
  -- Khóa hai ô theo thứ tự mã để hai lệnh ngược chiều không khóa chéo nhau.
  perform 1 from lanes where wh = p_wh and code in (fb.lane_code, z.code) order by code for update;
  select * into a from lanes where wh = p_wh and code = fb.lane_code;
  select * into z from lanes where wh = p_wh and code = z.code;
  select * into o from stock_ops where request_id = p_request;
  if o.id is not null then
    if o.actor_id <> p_actor or o.kind <> 'MOVE' or o.from_bin <> fb.code then raise exception 'Mã yêu cầu đã được dùng'; end if;
    return json_build_object('docNo', o.doc_no, 'qty', case when fn_has(p_actor, 'stock.view') then o.qty end, 'to', o.to_bin, 'repeat', true);
  end if;
  select * into tb from bins where wh = p_wh and lane_code = z.code and depth_no = p_to_depth;
  if tb.code is null then raise exception 'Vị trí sâu phải từ 1 đến % với ô %', z.depth, z.code; end if;
  if tb.code = fb.code then raise exception 'Vị trí đến trùng vị trí đi'; end if;
  if z.code <> a.code and z.locked_note is not null then raise exception 'Ô % đang khóa (%), không nhận hàng', z.code, z.locked_note; end if;
  if fn_lane_pending(p_wh, a.code) then raise exception 'Ô % đang có phiếu đếm chờ duyệt, chưa chuyển được', a.code; end if;
  if fn_lane_pending(p_wh, z.code) then raise exception 'Ô % đang có phiếu đếm chờ duyệt, chưa nhận hàng được', z.code; end if;
  if a.zone = 'QT' and z.zone <> 'QT' and not fn_has(p_actor, 'count.approve') then raise exception 'Đưa hàng ra khỏi khu biệt trữ cần thủ kho thực hiện'; end if;
  select * into s from stock where wh = p_wh and bin_code = fb.code and sku_code = v_sku and lot_code = v_lot;
  if s.qty is null then raise exception 'Vị trí % không có mã % lô %', fb.code, v_sku, v_lot; end if;
  select * into k from skus where code = v_sku;
  if p_all then v_qty := s.qty;
  else
    if coalesce(p_cases, 0) < 0 or coalesce(p_loose, 0) < 0 then raise exception 'Số lượng không được âm'; end if;
    v_qty := coalesce(p_cases, 0)::bigint * k.units_per_case + coalesce(p_loose, 0);
    if v_qty <= 0 then raise exception 'Số lượng chuyển phải lớn hơn 0'; end if;
    if v_qty > s.qty then raise exception 'Không đủ hàng tại vị trí %', fb.code; end if;
  end if;
  if z.zone = 'PL' and a.zone <> 'PL' and s.exp_date < fn_today() then raise exception 'Hàng đã hết hạn sử dụng, không châm sang khu lấy hàng'; end if;
  insert into stock_ops(doc_no, kind, wh, from_bin, to_bin, sku_code, lot_code, mfg_date, exp_date, qty, request_id, actor_id)
  values (fn_doc_no('CV', nextval('op_no_seq')), 'MOVE', p_wh, fb.code, tb.code, v_sku, v_lot, s.mfg_date, s.exp_date, v_qty, p_request, p_actor) returning * into o;
  perform fn_post('MOVE_OUT', p_wh, fb.code, v_sku, v_lot, s.mfg_date, s.exp_date, -v_qty::int, o.doc_no, p_actor);
  perform fn_post('MOVE_IN', p_wh, tb.code, v_sku, v_lot, s.mfg_date, s.exp_date, v_qty::int, o.doc_no, p_actor);
  if z.code <> a.code then perform fn_check_lane(p_wh, z.code); end if;
  -- Châm từ PW sang PL: nhắc (không chặn) nếu còn lô hạn sớm hơn đang nằm ở ô PW khác.
  if a.zone = 'PW' and z.zone = 'PL' then
    select json_build_object('lane', b.lane_code, 'lot', x.lot_code, 'exp', x.exp_date) into v_fefo
    from stock x join bins b on b.wh = x.wh and b.code = x.bin_code join lanes l on l.wh = b.wh and l.code = b.lane_code
    where x.wh = p_wh and x.sku_code = v_sku and l.zone = 'PW' and l.code <> a.code and l.locked_note is null and x.exp_date < s.exp_date and x.exp_date >= fn_today()
    order by x.exp_date, b.lane_code limit 1;
  end if;
  perform fn_audit(p_actor, 'STOCK_MOVE', o.doc_no, jsonb_build_object('wh', p_wh, 'from', fb.code, 'to', tb.code, 'sku', v_sku, 'lot', v_lot, 'qty', v_qty));
  return json_build_object('docNo', o.doc_no, 'qty', case when fn_has(p_actor, 'stock.view') then v_qty end, 'to', tb.code, 'repeat', false, 'fefo', v_fefo);
end $$;

-- Cất hàng mới nhập từ nhà máy / OEM. Chưa có bước QC (giai đoạn sau): nguồn và số chứng từ giao được lưu để đối chiếu.
create function fn_putaway(p_actor int, p_wh text, p_lane text, p_depth int, p_sku text, p_lot text, p_mfg date, p_exp date, p_cases int, p_loose int, p_source text, p_ref text, p_request uuid) returns json language plpgsql as $$
declare o stock_ops; z lanes; tb bins; k skus; v_qty bigint; v_lot text := upper(trim(coalesce(p_lot, '')));
begin
  perform fn_require(p_actor, 'stock.receive');
  z := fn_find_lane(p_wh, p_lane);
  select * into z from lanes where wh = p_wh and code = z.code for update;
  select * into o from stock_ops where request_id = p_request;
  if o.id is not null then
    if o.actor_id <> p_actor or o.kind <> 'RECEIVE' then raise exception 'Mã yêu cầu đã được dùng'; end if;
    return json_build_object('docNo', o.doc_no, 'qty', o.qty, 'to', o.to_bin, 'repeat', true);
  end if;
  if z.zone = 'QT' then raise exception 'Ô % là khu biệt trữ, hàng mới nhập không cất vào đây', z.code; end if;
  if z.locked_note is not null then raise exception 'Ô % đang khóa (%), không nhận hàng', z.code, z.locked_note; end if;
  if fn_lane_pending(p_wh, z.code) then raise exception 'Ô % đang có phiếu đếm chờ duyệt, chưa nhận hàng được', z.code; end if;
  select * into tb from bins where wh = p_wh and lane_code = z.code and depth_no = p_depth;
  if tb.code is null then raise exception 'Vị trí sâu phải từ 1 đến % với ô %', z.depth, z.code; end if;
  select * into k from skus where code = upper(trim(p_sku)) and is_active;
  if k.code is null then raise exception 'Không có SKU %', p_sku; end if;
  if v_lot = '' or p_exp is null then raise exception 'Bắt buộc nhập số lô và hạn sử dụng'; end if;
  if p_mfg is not null and (p_mfg > p_exp or p_mfg > fn_today()) then raise exception 'Ngày sản xuất không hợp lệ'; end if;
  if p_exp < fn_today() then raise exception 'Hàng đã hết hạn sử dụng, không nhập kho'; end if;
  if coalesce(p_cases, 0) < 0 or coalesce(p_loose, 0) < 0 then raise exception 'Số lượng không được âm'; end if;
  v_qty := coalesce(p_cases, 0)::bigint * k.units_per_case + coalesce(p_loose, 0);
  if v_qty <= 0 or v_qty > 10000000 then raise exception 'Số lượng của % phải lớn hơn 0 và hợp lý', k.code; end if;
  insert into stock_ops(doc_no, kind, wh, to_bin, sku_code, lot_code, mfg_date, exp_date, qty, source, ref, request_id, actor_id)
  values (fn_doc_no('NH', nextval('op_no_seq')), 'RECEIVE', p_wh, tb.code, k.code, v_lot, p_mfg, p_exp, v_qty, p_source, nullif(trim(p_ref), ''), p_request, p_actor) returning * into o;
  perform fn_post('RECEIVE', p_wh, tb.code, k.code, v_lot, p_mfg, p_exp, v_qty::int, o.doc_no, p_actor);
  perform fn_check_lane(p_wh, z.code);
  perform fn_audit(p_actor, 'STOCK_RECEIVE', o.doc_no, jsonb_build_object('wh', p_wh, 'to', tb.code, 'sku', k.code, 'lot', v_lot, 'qty', v_qty, 'source', p_source, 'ref', o.ref));
  return json_build_object('docNo', o.doc_no, 'qty', v_qty, 'to', tb.code, 'repeat', false);
end $$;

create function fn_lane_lock(p_actor int, p_wh text, p_lane text, p_locked boolean, p_note text) returns json language plpgsql as $$
declare l lanes; v text := nullif(trim(coalesce(p_note, '')), '');
begin
  perform fn_require(p_actor, 'lane.lock');
  l := fn_find_lane(p_wh, p_lane);
  select * into l from lanes where wh = p_wh and code = l.code for update;
  if p_locked and v is null then raise exception 'Khóa ô phải ghi lý do'; end if;
  update lanes set locked_note = case when p_locked then v end where wh = p_wh and code = l.code;
  perform fn_audit(p_actor, case when p_locked then 'LANE_LOCK' else 'LANE_UNLOCK' end, l.code, jsonb_build_object('wh', p_wh, 'note', coalesce(v, l.locked_note)));
  return json_build_object('code', l.code);
end $$;

create function fn_bin_pillar(p_actor int, p_wh text, p_lane text, p_depth int, p_pillar boolean) returns json language plpgsql as $$
declare l lanes;
begin
  perform fn_require(p_actor, 'lane.edit');
  l := fn_find_lane(p_wh, p_lane);
  update bins set near_pillar = p_pillar where wh = p_wh and lane_code = l.code and depth_no = p_depth;
  if not found then raise exception 'Vị trí sâu phải từ 1 đến % với ô %', l.depth, l.code; end if;
  perform fn_audit(p_actor, 'BIN_PILLAR', l.code, jsonb_build_object('wh', p_wh, 'depth', p_depth, 'pillar', p_pillar));
  return json_build_object('code', l.code);
end $$;

-- Đổi số vị trí sâu: thêm/bớt ở phía trong cùng. Chỉ bớt được vị trí đang trống; thêm được khi trên sơ đồ còn chỗ.
create function fn_lane_depth(p_actor int, p_wh text, p_lane text, p_depth int) returns json language plpgsql as $$
declare l lanes; b1 bins; b0 bins; dx int; dy int; i int; v_old int;
begin
  perform fn_require(p_actor, 'lane.edit');
  l := fn_find_lane(p_wh, p_lane);
  select * into l from lanes where wh = p_wh and code = l.code for update;
  v_old := l.depth;
  if p_depth < 1 or p_depth > 30 then raise exception 'Số vị trí sâu phải từ 1 đến 30'; end if;
  if p_depth = v_old then raise exception 'Ô % đang có đúng % vị trí sâu', l.code, v_old; end if;
  if fn_lane_pending(p_wh, l.code) then raise exception 'Ô % đang có phiếu đếm chờ duyệt, chưa đổi được', l.code; end if;
  if p_depth < v_old then
    if exists (select 1 from stock s join bins b on b.wh = s.wh and b.code = s.bin_code where b.wh = p_wh and b.lane_code = l.code and b.depth_no > p_depth) then
      raise exception 'Vị trí định bỏ đang có hàng, chuyển hàng ra trước'; end if;
    delete from bins where wh = p_wh and lane_code = l.code and depth_no > p_depth;
  else
    for i in v_old + 1 .. p_depth loop
      select * into b1 from bins where wh = p_wh and lane_code = l.code and depth_no = i - 1;
      select * into b0 from bins where wh = p_wh and lane_code = l.code and depth_no = i - 2;
      dx := b1.gx - b0.gx; dy := b1.gy - b0.gy;
      if b1.gx is not null and b0.gx is null then raise exception 'Ô % chỉ có 1 vị trí nên chưa xác định được hướng trên sơ đồ, cần cập nhật file layout', l.code; end if;
      if b1.gx is not null and exists (select 1 from bins where wh = p_wh and gx = b1.gx + dx and gy = b1.gy + dy) then
        raise exception 'Trên sơ đồ không còn chỗ phía trong ô % (vướng ô khác), cần cập nhật file layout', l.code; end if;
      insert into bins(wh, code, lane_code, depth_no, gx, gy) values (p_wh, l.code || '-' || lpad(i::text, 2, '0'), l.code, i, b1.gx + dx, b1.gy + dy);
    end loop;
  end if;
  update lanes set depth = p_depth where wh = p_wh and code = l.code;
  perform fn_audit(p_actor, 'LANE_DEPTH', l.code, jsonb_build_object('wh', p_wh, 'from', v_old, 'to', p_depth));
  return json_build_object('code', l.code, 'depth', p_depth);
end $$;

-- Thẻ kho: toàn bộ biến động theo vị trí / mã / lô / số chứng từ.
create function fn_movement_list(p_actor int, p_wh text, p_q text, p_page int, p_size int) returns json language plpgsql as $$
declare q text := '%' || coalesce(trim(p_q), '') || '%';
begin
  perform fn_require(p_actor, 'stock.view');
  return (with f as (select m.id, m.at, m.type, m.doc_ref as doc, m.bin_code as bin, m.sku_code as sku, k.name, m.lot_code as lot, m.qty_change as change, m.qty_after as after, k.uom, u.name as by,
      o.source, o.ref, case m.type when 'MOVE_OUT' then o.to_bin when 'MOVE_IN' then o.from_bin end as other
    from stock_movements m join skus k on k.code = m.sku_code join users u on u.id = m.actor_id left join stock_ops o on o.doc_no = m.doc_ref
    where m.wh = p_wh and (m.bin_code ilike q or m.sku_code ilike q or k.name ilike q or m.lot_code ilike q or m.doc_ref ilike q))
    select json_build_object('total', (select count(*) from f),
      'rows', (select coalesce(json_agg(x), '[]') from (select * from f order by id desc limit least(p_size, 20000) offset (greatest(p_page, 1) - 1) * p_size) x)));
end $$;

create or replace function fn_map(p_actor int, p_wh text) returns json language plpgsql as $$
declare see boolean;
begin
  perform fn_require(p_actor, 'map.view');
  see := fn_has(p_actor, 'stock.view');
  return (select coalesce(json_agg(json_build_object('code', l.code, 'zone', l.zone, 'rack', l.rack, 'depth', l.depth, 'sku', l.sku_code, 'locked', l.locked_note,
      'count', (select status from lane_counts c where c.wh = l.wh and c.lane_code = l.code and status <> 'REJECTED' order by (status = 'SUBMITTED') desc limit 1),
      'bins', (select json_agg(json_build_object('n', b.depth_no, 'x', b.gx, 'y', b.gy, 'p', b.near_pillar,
                 'q', case when see then (select coalesce(sum(qty), 0) from stock s where s.wh = b.wh and s.bin_code = b.code) end) order by b.depth_no)
               from bins b where b.wh = l.wh and b.lane_code = l.code)) order by l.code), '[]')
    from lanes l where l.wh = p_wh);
end $$;

create or replace function fn_lane_info(p_actor int, p_wh text, p_lane text) returns json language plpgsql as $$
declare l lanes;
begin
  perform fn_require(p_actor, 'count.submit');
  l := fn_find_lane(p_wh, p_lane);
  return json_build_object('code', l.code, 'zone', l.zone, 'depth', l.depth, 'sku', l.sku_code, 'skuName', (select name from skus where code = l.sku_code),
    'locked', l.locked_note, 'pending', fn_lane_pending(p_wh, l.code), 'rev', fn_lane_rev(p_wh, l.code), 'canEdit', fn_has(p_actor, 'stock.view'));
end $$;

-- Thêm loại phiếu và mốc biến động. Có giá trị mặc định nên bản web cũ vẫn gọi được trong lúc triển khai.
drop function fn_count_submit(int, text, text, jsonb, uuid);
create function fn_count_submit(p_actor int, p_wh text, p_lane text, p_lines jsonb, p_request uuid, p_rev bigint default null, p_kind text default 'COUNT') returns json language plpgsql as $$
declare c lane_counts; l lanes; r record; k skus; v_qty bigint;
begin
  perform fn_require(p_actor, 'count.submit');
  if p_kind = 'EDIT' then perform fn_require(p_actor, 'stock.view'); end if;
  select * into l from lanes where wh = p_wh and code = upper(trim(p_lane)) for update;
  if l.code is null then raise exception 'Không có ô %', p_lane; end if;
  select * into c from lane_counts where request_id = p_request;
  if c.id is not null then
    if c.counted_by <> p_actor or c.lane_code <> l.code then raise exception 'Mã yêu cầu đã được dùng'; end if;
    return json_build_object('id', c.id, 'docNo', c.doc_no, 'repeat', true);
  end if;
  if fn_lane_pending(p_wh, l.code) then raise exception 'Ô % đang có phiếu đếm chờ duyệt', l.code; end if;
  if p_rev is not null and p_rev <> fn_lane_rev(p_wh, l.code) then raise exception 'Ô % vừa có biến động tồn trong lúc đếm, quét lại ô và đếm lại', l.code; end if;
  insert into lane_counts(doc_no, wh, lane_code, counted_by, request_id, kind)
  values (fn_doc_no('KD', nextval('count_no_seq')), p_wh, l.code, p_actor, p_request, p_kind) returning * into c;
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
  perform fn_audit(p_actor, 'COUNT_SUBMIT', c.doc_no, jsonb_build_object('wh', p_wh, 'lane', l.code, 'lines', jsonb_array_length(p_lines), 'kind', p_kind));
  return json_build_object('id', c.id, 'docNo', c.doc_no, 'repeat', false);
end $$;

create or replace function fn_count_list(p_actor int, p_wh text, p_status text, p_page int) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'count.view');
  return json_build_object(
    'total', (select count(*) from lane_counts where wh = p_wh and status = p_status),
    'rows', (select coalesce(json_agg(x), '[]') from (
      select c.id, c.doc_no as "docNo", c.lane_code as lane, c.kind, c.status, c.counted_at as at, c.counted_by as "byId", u.name as by, d.name as decider, c.note,
        (select coalesce(json_agg(json_build_object('depth', n.depth_no, 'sku', n.sku_code, 'lot', n.lot_code, 'exp', n.exp_date, 'qty', n.qty) order by n.depth_no), '[]') from lane_count_lines n where n.count_id = c.id) as lines,
        (select coalesce(sum(s.qty), 0) from stock s join bins b on b.wh = s.wh and b.code = s.bin_code where b.wh = c.wh and b.lane_code = c.lane_code) as "systemQty",
        (select coalesce(sum(qty), 0) from lane_count_lines n where n.count_id = c.id) as "countQty"
      from lane_counts c join users u on u.id = c.counted_by left join users d on d.id = c.decided_by
      where c.wh = p_wh and c.status = p_status order by c.counted_at desc limit 50 offset (greatest(p_page, 1) - 1) * 50) x));
end $$;

-- Như cũ, chỉ khác: ô đã có biến động (cất/chuyển hàng) thì lần đếm đầu ghi là điều chỉnh, không phải tồn đầu kỳ.
create or replace function fn_count_decide(p_actor int, p_id bigint, p_approve boolean, p_note text) returns json language plpgsql as $$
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
    v_type := case when fn_lane_rev(c.wh, c.lane_code) > 0 or exists (select 1 from lane_counts where wh = c.wh and lane_code = c.lane_code and status = 'APPROVED') then 'COUNT_ADJ' else 'OPENING' end;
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
  perform fn_audit(p_actor, case when p_approve then 'COUNT_APPROVE' else 'COUNT_REJECT' end, c.doc_no, jsonb_build_object('wh', c.wh, 'changes', v_changes, 'note', p_note));
  return json_build_object('docNo', c.doc_no, 'changes', v_changes);
end $$;
