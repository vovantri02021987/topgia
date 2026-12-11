-- Vận hành khu PL: mỗi ô pallet khu PL chọn đúng một mã hàng được phép và ghi mức lấp đầy 0 / 50 / 100%.
-- Trạng thái này độc lập với tồn kho: không ghi thẻ kho, không đổi số lượng, không có thao tác chuyển vị trí.
-- Mã được phép của một hàng = mã chính (lanes.sku_code) + các mã thêm cùng nhóm hàng với mã chính (pl_slot_skus).
create table pl_slot_skus(
  wh text not null, lane_code text not null, sku_code text not null references skus(code),
  added_by int not null references users(id), added_at timestamptz not null default now(),
  primary key (wh, lane_code, sku_code),
  foreign key (wh, lane_code) references lanes(wh, code) on update cascade on delete cascade);

create table pl_slot_state(
  wh text not null, bin_code text not null, sku_code text references skus(code),
  fill_pct smallint not null check (fill_pct in (0, 50, 100)),
  updated_by int not null references users(id), updated_at timestamptz not null default now(),
  primary key (wh, bin_code),
  foreign key (wh, bin_code) references bins(wh, code) on update cascade on delete cascade,
  check (fill_pct = 0 or sku_code is not null));
create index pl_slot_state_sku on pl_slot_state(sku_code);

-- Mã được phép của một hàng PL. Mã thêm chỉ tính khi còn cùng nhóm hàng với mã chính (đổi nhóm hay đổi mã chính thì mã lệch nhóm tự ngừng tính).
create function fn_pl_allowed(p_wh text, p_lane text) returns table(code text, name text, is_main boolean) language sql stable as $$
  select k.code, k.name, true from lanes l join skus k on k.code = l.sku_code where l.wh = p_wh and l.code = p_lane
  union all
  select k.code, k.name, false
    from pl_slot_skus x join lanes l on l.wh = x.wh and l.code = x.lane_code join skus m on m.code = l.sku_code join skus k on k.code = x.sku_code
    where x.wh = p_wh and x.lane_code = p_lane and k.is_active and k.code <> l.sku_code and k.category is not distinct from m.category
$$;

-- Bảng vận hành khu PL của một kho: chỉ số cốt lõi, theo dãy, mức lấp đầy từng ô đã cập nhật, mã được phép từng hàng, danh sách ô cần châm.
-- Chỉ tính ô thuộc hàng đã chỉ định mã và không bị khóa. Ô chưa có bản ghi = chưa cập nhật (tính như trống khi lấy tỷ lệ lấp đầy).
create function fn_pl_board(p_actor int, p_wh text) returns json language plpgsql stable as $$
begin
  perform fn_require(p_actor, 'map.view');
  return (
    with al as (select l.code lane, a.code sku from lanes l cross join lateral fn_pl_allowed(l.wh, l.code) a where l.wh = p_wh and l.zone = 'PL'),
    b as (select bn.code bin, l.code lane, l.rack, l.sku_code main, l.locked_note lk, s.sku_code sku, s.fill_pct fill, s.updated_at at, s.updated_by uby,
            (s.sku_code is not null and not exists (select 1 from al where al.lane = l.code and al.sku = s.sku_code)) wrong
          from lanes l join bins bn on bn.wh = l.wh and bn.lane_code = l.code
          left join pl_slot_state s on s.wh = bn.wh and s.bin_code = bn.code
          where l.wh = p_wh and l.zone = 'PL'),
    d as (select * from b where lk is null and main is not null)
    select json_build_object(
      'can', json_build_object('set', fn_has(p_actor, 'stock.receive'), 'allow', fn_has(p_actor, 'slot.assign')),
      'kpi', json_build_object(
        'lanes', (select count(distinct lane) from b), 'positions', (select count(*) from b), 'locked', (select count(*) from b where lk is not null),
        'undesignated', (select count(*) from b where lk is null and main is null), 'designated', (select count(*) from d),
        'full', (select count(*) from d where fill = 100), 'half', (select count(*) from d where fill = 50),
        'empty', (select count(*) from d where coalesce(fill, 0) = 0), 'refill', (select count(*) from d where fill = 0 and sku is not null),
        'untouched', (select count(*) from d where fill is null), 'fresh', (select count(*) from d where at > now() - interval '24 hours'),
        'wrong', (select count(*) from d where wrong), 'skus', (select count(distinct sku) from d where fill > 0),
        'rate', (select case when count(*) = 0 then 0 else round(sum(coalesce(fill, 0))::numeric / count(*)) end from d)),
      'racks', (select coalesce(json_agg(x order by x.rack), '[]') from
        (select rack, count(*) n, round(sum(coalesce(fill, 0))::numeric / count(*)) rate, count(*) filter (where fill = 0 and sku is not null) refill from d group by rack) x),
      'slots', (select coalesce(json_agg(json_build_object('bin', b.bin, 'sku', b.sku, 'name', k.name, 'fill', b.fill, 'at', b.at, 'by', u.name, 'wrong', b.wrong) order by b.bin), '[]')
        from b left join skus k on k.code = b.sku left join users u on u.id = b.uby where b.fill is not null),
      'lanes', (select coalesce(json_agg(json_build_object('lane', l.code, 'rack', l.rack, 'group', m.category,
          'allowed', (select json_agg(json_build_object('sku', a.code, 'name', a.name, 'main', a.is_main) order by a.is_main desc, a.code) from fn_pl_allowed(l.wh, l.code) a)) order by l.code), '[]')
        from lanes l join skus m on m.code = l.sku_code where l.wh = p_wh and l.zone = 'PL'),
      'refill', (select coalesce(json_agg(r order by r.bin), '[]') from
        (select d.bin, d.sku, k.name from d join skus k on k.code = d.sku where d.fill = 0 order by d.bin limit 40) r)));
end $$;

-- Cập nhật một ô pallet khu PL: chọn đúng một mã trong danh sách được phép của hàng và mức lấp đầy 0 / 50 / 100%.
-- Mức 0% có thể để trống mã (ô trống, chưa dành cho mã nào) hoặc giữ mã (hết hàng, chờ châm). Mức > 0% bắt buộc có mã.
create function fn_pl_slot_set(p_actor int, p_wh text, p_bin text, p_sku text, p_fill int) returns json language plpgsql as $$
declare b bins; l lanes; old pl_slot_state; v_sku text := nullif(upper(trim(coalesce(p_sku, ''))), '');
begin
  perform fn_require(p_actor, 'stock.receive');
  if p_fill is null or p_fill not in (0, 50, 100) then raise exception 'Mức lấp đầy chỉ được chọn 0, 50 hoặc 100%%'; end if;
  select * into b from bins where wh = p_wh and code = upper(trim(coalesce(p_bin, '')));
  if not found then raise exception 'Không có vị trí %', p_bin; end if;
  select * into l from lanes where wh = b.wh and code = b.lane_code;
  if l.zone <> 'PL' then raise exception 'Chỉ cập nhật mức lấp đầy cho vị trí khu PL'; end if;
  if l.locked_note is not null then raise exception 'Hàng % đang khóa (%), không cập nhật được', l.code, l.locked_note; end if;
  if l.sku_code is null then raise exception 'Hàng % chưa được chỉ định mã hàng', l.code; end if;
  if p_fill > 0 and v_sku is null then raise exception 'Chọn mã hàng cho vị trí này'; end if;
  if v_sku is not null and not exists (select 1 from fn_pl_allowed(l.wh, l.code) a where a.code = v_sku) then
    raise exception 'Mã % không nằm trong danh sách được phép của hàng %', v_sku, l.code; end if;
  select * into old from pl_slot_state where wh = b.wh and bin_code = b.code for update;
  insert into pl_slot_state(wh, bin_code, sku_code, fill_pct, updated_by) values (b.wh, b.code, v_sku, p_fill, p_actor)
    on conflict (wh, bin_code) do update set sku_code = excluded.sku_code, fill_pct = excluded.fill_pct, updated_by = excluded.updated_by, updated_at = now();
  perform fn_audit(p_actor, 'PL_SLOT', b.code, jsonb_build_object('sku', v_sku, 'fill', p_fill, 'old_sku', old.sku_code, 'old_fill', old.fill_pct));
  return json_build_object('bin', b.code, 'sku', v_sku, 'fill', p_fill);
end $$;

-- Đặt danh sách mã thêm của một hàng PL (không gồm mã chính). Mã thêm phải cùng nhóm hàng với mã chính; tối đa 10 mã mỗi hàng kể cả mã chính.
create function fn_pl_allow_set(p_actor int, p_wh text, p_lane text, p_extra jsonb) returns json language plpgsql as $$
declare l lanes; m skus; k skus; v text; v_list text[];
begin
  perform fn_require(p_actor, 'slot.assign');
  select * into l from lanes where wh = p_wh and code = upper(trim(coalesce(p_lane, '')));
  if not found then raise exception 'Không có hàng %', p_lane; end if;
  if l.zone <> 'PL' then raise exception 'Chỉ chỉ định mã cho hàng khu PL'; end if;
  if l.sku_code is null then raise exception 'Hàng % chưa có mã chính. Gán mã chính ở Sơ đồ kho trước', l.code; end if;
  select * into m from skus where code = l.sku_code;
  select coalesce(array_agg(distinct upper(trim(x))), '{}') into v_list from jsonb_array_elements_text(coalesce(p_extra, '[]'::jsonb)) x where upper(trim(x)) <> l.sku_code and trim(x) <> '';
  if cardinality(v_list) > 9 then raise exception 'Mỗi hàng tối đa 10 mã hàng (kể cả mã chính)'; end if;
  foreach v in array v_list loop
    select * into k from skus where code = v and is_active;
    if not found then raise exception 'Mã % không có trong danh mục', v; end if;
    if k.category is distinct from m.category then
      raise exception 'Mã % thuộc nhóm "%", khác nhóm "%" của mã chính %. Chỉ chọn mã cùng nhóm hàng', v, coalesce(k.category, 'Chưa phân nhóm'), coalesce(m.category, 'Chưa phân nhóm'), m.code; end if;
  end loop;
  delete from pl_slot_skus where wh = l.wh and lane_code = l.code;
  insert into pl_slot_skus(wh, lane_code, sku_code, added_by) select l.wh, l.code, x, p_actor from unnest(v_list) x;
  perform fn_audit(p_actor, 'PL_ALLOW', l.code, jsonb_build_object('main', l.sku_code, 'extra', to_jsonb(v_list)));
  return (select json_agg(json_build_object('sku', a.code, 'name', a.name, 'main', a.is_main) order by a.is_main desc, a.code) from fn_pl_allowed(l.wh, l.code) a);
end $$;
