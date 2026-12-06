-- Số lô không bắt buộc khi cất hàng và kiểm đếm. Hàng không ghi lô lưu lot_code = ''.

-- Đếm mù bỏ trống số lô: giữ số lô đang ghi của đúng mã hàng trong ô (ưu tiên đúng vị trí), kèm NSX/HSD.
-- Chỉ điền khi chỉ có đúng 1 lô để chọn và người đếm không ghi lô nào cho mã đó trong cả phiếu; không đủ chắc thì để trống.
create function fn_count_fill_lot(p_count bigint) returns void language plpgsql as $$
declare c lane_counts; n record; v_lot text; v_mfg date; v_exp date; v_typed text[];
begin
  select * into c from lane_counts where id = p_count;
  if c.kind <> 'COUNT' then return; end if;
  select coalesce(array_agg(distinct sku_code), '{}') into v_typed from lane_count_lines where count_id = p_count and lot_code <> '';
  for n in select * from lane_count_lines where count_id = p_count and lot_code = '' and sku_code <> all (v_typed) order by id loop
    select min(s.lot_code) into v_lot from stock s join bins b on b.wh = s.wh and b.code = s.bin_code
      where b.wh = c.wh and b.lane_code = c.lane_code and b.depth_no = n.depth_no and s.sku_code = n.sku_code
      having count(distinct s.lot_code) = 1;
    if v_lot is null and not exists (select 1 from stock s join bins b on b.wh = s.wh and b.code = s.bin_code
        where b.wh = c.wh and b.lane_code = c.lane_code and b.depth_no = n.depth_no and s.sku_code = n.sku_code) then
      select min(s.lot_code) into v_lot from stock s join bins b on b.wh = s.wh and b.code = s.bin_code
        where b.wh = c.wh and b.lane_code = c.lane_code and s.sku_code = n.sku_code
        having count(distinct s.lot_code) = 1;
    end if;
    continue when coalesce(v_lot, '') = '';
    select s.mfg_date, s.exp_date into v_mfg, v_exp from stock s join bins b on b.wh = s.wh and b.code = s.bin_code
      where b.wh = c.wh and b.lane_code = c.lane_code and s.sku_code = n.sku_code and s.lot_code = v_lot
      order by (b.depth_no = n.depth_no) desc limit 1;
    update lane_count_lines set lot_code = v_lot,
      mfg_date = case when mfg_date is null and exp_date is null then v_mfg else mfg_date end,
      exp_date = case when mfg_date is null and exp_date is null then v_exp else exp_date end
      where id = n.id;
  end loop;
end $$;

-- Sửa đúng các đoạn liên quan trong định nghĩa đang chạy; không tìm thấy đoạn cần sửa thì dừng cả migration.
create function pg_temp.sua(p_fn text, p_old text, p_new text) returns void language plpgsql as $$
declare v_oid oid; v_def text;
begin
  select p.oid into strict v_oid from pg_proc p join pg_namespace n on n.oid = p.pronamespace where n.nspname = 'public' and p.proname = p_fn;
  v_def := pg_get_functiondef(v_oid);
  if strpos(v_def, p_old) = 0 then raise exception 'Migration 012: không thấy đoạn cần sửa trong %: %', p_fn, p_old; end if;
  execute replace(v_def, p_old, p_new);
end $$;

select pg_temp.sua('fn_putaway', $s$if v_lot = '' then raise exception 'Bắt buộc nhập số lô'; end if;$s$, '');
select pg_temp.sua('fn_count_submit', $s$if coalesce(trim(r.lot), '') = '' then raise exception 'Bắt buộc nhập số lô'; end if;$s$, '');
select pg_temp.sua('fn_count_submit', 'upper(trim(r.lot))', $s$upper(trim(coalesce(r.lot, '')))$s$);
select pg_temp.sua('fn_count_submit', 'r.depth, k.code, r.lot; end if;', $s$r.depth, k.code, coalesce(nullif(trim(r.lot), ''), '(không ghi)'); end if;$s$);
select pg_temp.sua('fn_count_submit', 'perform fn_check_count(c.id);', 'perform fn_count_fill_lot(c.id);
  perform fn_check_count(c.id);');
select pg_temp.sua('fn_move', 'fb.code, v_sku, v_lot; end if;', $s$fb.code, v_sku, coalesce(nullif(v_lot, ''), '(không ghi)'); end if;$s$);
select pg_temp.sua('fn_post', $s$'Lô % tại % đang ghi NSX/HSD khác', p_lot, p_bin$s$, $s$'Lô % tại % đang ghi NSX/HSD khác', coalesce(nullif(p_lot, ''), '(không ghi)'), p_bin$s$);
select pg_temp.sua('fn_check_lane', '(ô % đang có hàng khác)', '(ô % đang có hàng khác hoặc lô khác). Ghi đúng số lô đang có trong ô, hoặc chọn ô khác');
