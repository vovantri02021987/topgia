-- Cập nhật vị trí nhập theo PALLET NGUYÊN + THÙNG/KIỆN LẺ; hạn sử dụng không còn bắt buộc.
-- Từ đây số tồn tính bằng thùng/kiện: Tổng = pallet nguyên x skus.cases_per_pallet (quy cách xếp pallet) + thùng/kiện lẻ.
do $$ begin
  if exists (select 1 from stock) or exists (select 1 from lane_count_lines l join lane_counts c on c.id = l.count_id where c.status = 'SUBMITTED') then
    if exists (select 1 from skus where units_per_case > 1) then raise exception 'Đang có tồn theo đơn vị lẻ, phải quy đổi sang thùng/kiện trước khi áp dụng'; end if;
  end if;
end $$;
alter table stock alter column exp_date drop not null;
alter table stock_ops alter column exp_date drop not null;
alter table lane_count_lines alter column exp_date drop not null;

create function fn_line_qty(p_sku text, p_pallets int, p_loose int) returns bigint language plpgsql stable as $$
declare v_per int;
begin
  if coalesce(p_pallets, 0) < 0 or coalesce(p_loose, 0) < 0 then raise exception 'Số lượng không được âm'; end if;
  if coalesce(p_pallets, 0) = 0 then return coalesce(p_loose, 0); end if;
  select cases_per_pallet into v_per from skus where code = p_sku;
  if v_per is null then raise exception 'Mã % chưa có quy cách xếp pallet, nhập tổng số vào ô Số thùng/kiện lẻ', p_sku; end if;
  return p_pallets::bigint * v_per + coalesce(p_loose, 0);
end $$;
-- Hạn dùng không nhập tay: giữ giá trị đã có, nếu không thì suy từ NSX + hạn dùng của mã (nếu khai).
create function fn_exp(p_sku text, p_mfg date, p_exp date) returns date language sql stable as $$
  select coalesce(p_exp, p_mfg + (select shelf_life_days from skus where code = p_sku)) $$;

create or replace function fn_check_count(p_count bigint) returns void language plpgsql as $$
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
    if (select greatest(count(distinct exp_date), count(distinct mfg_date)) from lane_count_lines where count_id = p_count) > 1 then
      raise exception 'Cùng một lô phải cùng NSX và HSD'; end if;
  end if;
end $$;
create or replace function fn_check_lane(p_wh text, p_lane text) returns void language plpgsql as $$
declare l lanes; n_sku int; n_lot int; n_date int; v_other text;
begin
  select * into l from lanes where wh = p_wh and code = p_lane;
  select count(distinct s.sku_code), count(distinct (s.sku_code, s.lot_code)), greatest(count(distinct s.exp_date), count(distinct s.mfg_date)), min(s.sku_code) filter (where s.sku_code is distinct from l.sku_code)
    into n_sku, n_lot, n_date, v_other from stock s join bins b on b.wh = s.wh and b.code = s.bin_code where b.wh = p_wh and b.lane_code = p_lane;
  if l.zone = 'PL' then
    if l.sku_code is not null and v_other is not null then raise exception 'Ô % chỉ được chứa mã %', l.code, l.sku_code; end if;
    if n_sku > 1 then raise exception 'Mỗi ô PL chỉ chứa tối đa 1 mã hàng (ô % đang có mã khác)', l.code; end if;
  elsif l.zone = 'PW' then
    if n_lot > 1 then raise exception 'Mỗi ô PW chỉ chứa 1 mã hàng và 1 lô (ô % đang có hàng khác)', l.code; end if;
    if n_date > 1 then raise exception 'Cùng một lô phải cùng NSX và HSD'; end if;
  end if;
end $$;
create or replace function fn_post(p_type text, p_wh text, p_bin text, p_sku text, p_lot text, p_mfg date, p_exp date, p_change int, p_doc text, p_actor int) returns void language plpgsql as $$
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
  else update stock set qty = v_after, mfg_date = coalesce(mfg_date, p_mfg), exp_date = coalesce(exp_date, p_exp) where wh = p_wh and bin_code = p_bin and sku_code = p_sku and lot_code = p_lot;
  end if;
  insert into stock_movements(type, wh, bin_code, sku_code, lot_code, qty_change, qty_after, doc_ref, actor_id)
  values (p_type, p_wh, p_bin, p_sku, p_lot, p_change, v_after, p_doc, p_actor);
end $$;
create or replace function fn_lane_items(p_actor int, p_wh text, p_lane text) returns json language plpgsql as $$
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
        'perPallet', k.cases_per_pallet, 'uom', k.uom, 'qty', case when see then s.qty end) order by b.depth_no, s.exp_date, s.sku_code), '[]')
      from stock s join bins b on b.wh = s.wh and b.code = s.bin_code join skus k on k.code = s.sku_code where b.wh = p_wh and b.lane_code = l.code));
end $$;
create or replace function fn_sku_get(p_actor int, p_code text) returns json language plpgsql as $$
declare k skus;
begin
  perform fn_require(p_actor, 'stock.receive');
  select * into k from skus where code = upper(trim(p_code)) and is_active;
  if k.code is null then raise exception 'Không có SKU %', upper(trim(p_code)); end if;
  return json_build_object('code', k.code, 'name', k.name, 'perPallet', k.cases_per_pallet, 'uom', k.uom, 'shelfLife', k.shelf_life_days);
end $$;
create or replace function fn_sku_search(p_actor int, p_q text) returns json language plpgsql stable as $$
declare q text := trim(regexp_replace(fn_fold(p_q), '\s+', ' ', 'g')); words text[];
begin
  perform fn_require(p_actor, 'sku.view');
  if q = '' then return json_build_object('total', 0, 'rows', '[]'::json); end if;
  words := string_to_array(q, ' ');
  return (with m as (
      select s.code, s.name, s.pack_spec, s.uom, s.cases_per_pallet, fn_fold(s.code) fc, fn_fold(s.name) fname from skus s
      where s.is_active and not exists (select 1 from unnest(words) w where strpos(fn_fold(s.code || ' ' || s.name || ' ' || coalesce(s.pack_spec, '')), w) = 0)),
    r as (select *, row_number() over (order by (fc = q) desc, (strpos(fname, q) = 1) desc, (strpos(fname, q) > 0) desc, length(name), code) rn from m)
    select json_build_object('total', (select count(*) from m),
      'rows', coalesce((select json_agg(json_build_object('code', code, 'name', name, 'packSpec', pack_spec, 'uom', uom, 'perPallet', cases_per_pallet) order by rn) from r where rn <= 20), '[]'::json)));
end $$;
drop function fn_move(int, text, text, text, text, text, int, int, int, boolean, uuid);
create function fn_move(p_actor int, p_wh text, p_from_bin text, p_sku text, p_lot text, p_to_lane text, p_to_depth int, p_pallets int, p_loose int, p_all boolean, p_request uuid) returns json language plpgsql as $$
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
    v_qty := fn_line_qty(v_sku, p_pallets, p_loose);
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
drop function fn_putaway(int, text, text, int, text, text, date, date, int, int, text, text, uuid);
create function fn_putaway(p_actor int, p_wh text, p_lane text, p_depth int, p_sku text, p_lot text, p_mfg date, p_exp date, p_pallets int, p_loose int, p_source text, p_ref text, p_request uuid) returns json language plpgsql as $$
declare v_exp date; o stock_ops; z lanes; tb bins; k skus; v_qty bigint; v_lot text := upper(trim(coalesce(p_lot, '')));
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
  if v_lot = '' then raise exception 'Bắt buộc nhập số lô'; end if;
  v_exp := fn_exp(k.code, p_mfg, p_exp);
  if p_mfg is not null and (p_mfg > v_exp or p_mfg > fn_today()) then raise exception 'Ngày sản xuất không hợp lệ'; end if;
  if v_exp < fn_today() then raise exception 'Hàng đã hết hạn sử dụng, không nhập kho'; end if;
  v_qty := fn_line_qty(k.code, p_pallets, p_loose);
  if v_qty <= 0 or v_qty > 10000000 then raise exception 'Số lượng của % phải lớn hơn 0 và hợp lý', k.code; end if;
  insert into stock_ops(doc_no, kind, wh, to_bin, sku_code, lot_code, mfg_date, exp_date, qty, source, ref, request_id, actor_id)
  values (fn_doc_no('NH', nextval('op_no_seq')), 'RECEIVE', p_wh, tb.code, k.code, v_lot, p_mfg, v_exp, v_qty, p_source, nullif(trim(p_ref), ''), p_request, p_actor) returning * into o;
  perform fn_post('RECEIVE', p_wh, tb.code, k.code, v_lot, p_mfg, v_exp, v_qty::int, o.doc_no, p_actor);
  perform fn_check_lane(p_wh, z.code);
  perform fn_audit(p_actor, 'STOCK_RECEIVE', o.doc_no, jsonb_build_object('wh', p_wh, 'to', tb.code, 'sku', k.code, 'lot', v_lot, 'qty', v_qty, 'source', p_source, 'ref', o.ref));
  return json_build_object('docNo', o.doc_no, 'qty', v_qty, 'to', tb.code, 'repeat', false);
end $$;
create or replace function fn_count_submit(p_actor int, p_wh text, p_lane text, p_lines jsonb, p_request uuid, p_rev bigint default null, p_kind text default 'COUNT') returns json language plpgsql as $$
declare v_exp date; c lane_counts; l lanes; r record; k skus; v_qty bigint;
begin
  perform fn_require(p_actor, 'count.submit');
  if exists (select 1 from jsonb_array_elements(p_lines) e where e ? 'cases') then raise exception 'Ứng dụng vừa được cập nhật, tải lại trang rồi nhập lại'; end if;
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
  for r in select * from jsonb_to_recordset(p_lines) as x(depth int, sku text, lot text, mfg date, exp date, pallets int, loose int) loop
    select * into k from skus where code = upper(trim(r.sku)) and is_active;
    if k.code is null then raise exception 'Không có SKU %', r.sku; end if;
    v_qty := fn_line_qty(k.code, r.pallets, r.loose);
    if v_qty <= 0 or v_qty > 10000000 then raise exception 'Số lượng của % phải lớn hơn 0 và hợp lý', k.code; end if;
    if coalesce(trim(r.lot), '') = '' then raise exception 'Bắt buộc nhập số lô'; end if;
    v_exp := fn_exp(k.code, r.mfg, r.exp);
    if r.mfg is not null and r.mfg > v_exp then raise exception 'Ngày sản xuất sau hạn sử dụng'; end if;
    if exists (select 1 from lane_count_lines where count_id = c.id and depth_no = r.depth and sku_code = k.code and lot_code = upper(trim(r.lot))) then
      raise exception 'Trùng dòng: vị trí sâu %, mã %, lô %', r.depth, k.code, r.lot; end if;
    insert into lane_count_lines(count_id, depth_no, sku_code, lot_code, mfg_date, exp_date, qty)
    values (c.id, r.depth, k.code, upper(trim(r.lot)), r.mfg, v_exp, v_qty);
  end loop;
  perform fn_check_count(c.id);
  perform fn_audit(p_actor, 'COUNT_SUBMIT', c.doc_no, jsonb_build_object('wh', p_wh, 'lane', l.code, 'lines', jsonb_array_length(p_lines), 'kind', p_kind));
  return json_build_object('id', c.id, 'docNo', c.doc_no, 'repeat', false);
end $$;
