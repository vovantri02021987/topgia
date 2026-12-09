-- Mã hàng và mã vị trí pallet thêm chuỗi "-01" trước số cuối: PL-H-01-03 -> PL-H-01-01-03, vị trí PL-H-01-03-02 -> PL-H-01-01-03-02.
-- Áp dụng khu PL và PW của mọi kho (khu QT giữ nguyên). Tem QR in theo mã mới; tem cũ không còn dùng được.
alter table bins drop constraint bins_wh_lane_code_fkey;
alter table lane_counts drop constraint lane_counts_wh_lane_code_fkey;
alter table stocktake_lanes drop constraint stocktake_lanes_wh_lane_code_fkey;
alter table stock drop constraint stock_wh_bin_code_fkey;

create temp table _ren_lane as
  select wh, code as old_code, regexp_replace(code, '-([^-]+)$', '-01-\1') as new_code from lanes where zone in ('PL', 'PW');
create temp table _ren_bin as
  select b.wh, b.code as old_code, r.new_code || '-' || lpad(b.depth_no::text, 2, '0') as new_code
    from bins b join _ren_lane r on r.wh = b.wh and r.old_code = b.lane_code;

do $$ begin
  if exists (select 1 from _ren_lane group by wh, new_code having count(*) > 1) or exists (select 1 from _ren_bin group by wh, new_code having count(*) > 1) then
    raise exception 'Mã mới bị trùng, dừng đổi mã'; end if;
  if exists (select 1 from _ren_lane r join lanes l on l.wh = r.wh and l.code = r.new_code) then raise exception 'Mã hàng mới đã tồn tại'; end if;
end $$;

update lanes l set code = r.new_code from _ren_lane r where l.wh = r.wh and l.code = r.old_code;
update bins b set code = r.new_code from _ren_bin r where b.wh = r.wh and b.code = r.old_code;
update bins b set lane_code = r.new_code from _ren_lane r where b.wh = r.wh and b.lane_code = r.old_code;
update lane_counts c set lane_code = r.new_code from _ren_lane r where c.wh = r.wh and c.lane_code = r.old_code;
update stocktake_lanes c set lane_code = r.new_code from _ren_lane r where c.wh = r.wh and c.lane_code = r.old_code;
update stock s set bin_code = r.new_code from _ren_bin r where s.wh = r.wh and s.bin_code = r.old_code;
-- Sổ kho và nhật ký thao tác bị khóa sửa: mở khóa đúng một lần để ghi lại mã vị trí mới (số lượng, loại, thời điểm giữ nguyên), rồi khóa lại.
alter table stock_movements disable trigger t_ledger_immutable;
alter table stock_ops disable trigger t_ops_immutable;
update stock_movements s set bin_code = r.new_code from _ren_bin r where s.wh = r.wh and s.bin_code = r.old_code;
update stock_ops s set from_bin = r.new_code from _ren_bin r where s.wh = r.wh and s.from_bin = r.old_code;
update stock_ops s set to_bin = r.new_code from _ren_bin r where s.wh = r.wh and s.to_bin = r.old_code;
alter table stock_movements enable trigger t_ledger_immutable;
alter table stock_ops enable trigger t_ops_immutable;

drop table _ren_bin; drop table _ren_lane;
alter table bins add constraint bins_wh_lane_code_fkey foreign key (wh, lane_code) references lanes(wh, code);
alter table lane_counts add constraint lane_counts_wh_lane_code_fkey foreign key (wh, lane_code) references lanes(wh, code);
alter table stocktake_lanes add constraint stocktake_lanes_wh_lane_code_fkey foreign key (wh, lane_code) references lanes(wh, code);
alter table stock add constraint stock_wh_bin_code_fkey foreign key (wh, bin_code) references bins(wh, code);

-- Tem: trả thêm danh sách mã từng vị trí pallet để in tem theo vị trí.
create or replace function fn_labels(p_actor int, p_wh text, p_rack text) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'label.print');
  perform fn_audit(p_actor, 'LABEL_PRINT', p_rack, jsonb_build_object('wh', p_wh));
  return (select coalesce(json_agg(json_build_object('code', l.code, 'depth', l.depth, 'sku', l.sku_code, 'name', k.name,
      'bins', (select coalesce(json_agg(b.code order by b.depth_no), '[]') from bins b where b.wh = l.wh and b.lane_code = l.code)) order by l.code), '[]')
    from lanes l left join skus k on k.code = l.sku_code where l.wh = p_wh and l.rack = p_rack);
end $$;
