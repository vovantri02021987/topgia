-- Hàng PW: được chứa tối đa 2 mã hàng, hai mã phải cùng nhóm hàng; mỗi mã vẫn chỉ 1 lô. NSX/HSD kiểm theo từng lô (không so giữa hai mã khác nhau).
create or replace function fn_check_lane(p_wh text, p_lane text) returns void language plpgsql as $$
declare l lanes; n_sku int; n_lot int; n_date int; n_cat int; n_nocat int; v_other text;
begin
  select * into l from lanes where wh = p_wh and code = p_lane;
  select count(distinct s.sku_code), count(distinct (s.sku_code, s.lot_code)), min(s.sku_code) filter (where s.sku_code is distinct from l.sku_code),
         count(distinct k.category), count(distinct s.sku_code) filter (where k.category is null)
    into n_sku, n_lot, v_other, n_cat, n_nocat
    from stock s join bins b on b.wh = s.wh and b.code = s.bin_code left join skus k on k.code = s.sku_code where b.wh = p_wh and b.lane_code = p_lane;
  select count(*) into n_date from (select 1 from stock s join bins b on b.wh = s.wh and b.code = s.bin_code where b.wh = p_wh and b.lane_code = p_lane
    group by s.sku_code, s.lot_code having count(distinct s.exp_date) > 1 or count(distinct s.mfg_date) > 1) t;
  if l.zone = 'PL' then
    if l.sku_code is not null and v_other is not null then raise exception 'Hàng % chỉ được chứa mã %', l.code, l.sku_code; end if;
    if n_sku > 1 then raise exception 'Mỗi hàng PL chỉ chứa tối đa 1 mã hàng (hàng % đang có mã khác)', l.code; end if;
  elsif l.zone = 'PW' then
    if n_sku > 2 then raise exception 'Mỗi hàng PW chỉ chứa tối đa 2 mã hàng (hàng % đang có % mã)', l.code, n_sku; end if;
    if n_sku = 2 and (n_cat <> 1 or n_nocat > 0) then raise exception 'Hai mã trong cùng một hàng PW phải cùng nhóm hàng (hàng %)', l.code; end if;
    if n_lot > n_sku then raise exception 'Mỗi mã trong hàng PW chỉ chứa 1 lô (hàng % đang có lô khác). Ghi đúng số lô đang có trong hàng, hoặc chọn hàng khác', l.code; end if;
    if n_date > 0 then raise exception 'Cùng một lô phải cùng NSX và HSD'; end if;
  end if;
end $$;

create or replace function fn_check_count(p_count bigint) returns void language plpgsql as $$
declare c lane_counts; l lanes; n_sku int; n_lot int; n_cat int; n_nocat int;
begin
  select * into c from lane_counts where id = p_count;
  select * into l from lanes where wh = c.wh and code = c.lane_code;
  if exists (select 1 from lane_count_lines where count_id = p_count and (depth_no < 1 or depth_no > l.depth)) then
    raise exception 'Vị trí pallet phải từ 1 đến % với hàng %', l.depth, l.code; end if;
  if l.zone = 'PL' then
    if l.sku_code is not null and exists (select 1 from lane_count_lines where count_id = p_count and sku_code <> l.sku_code) then
      raise exception 'Hàng % chỉ được chứa mã %', l.code, l.sku_code; end if;
    if (select count(distinct sku_code) from lane_count_lines where count_id = p_count) > 1 then
      raise exception 'Mỗi hàng PL chỉ chứa tối đa 1 mã hàng'; end if;
  elsif l.zone = 'PW' then
    select count(distinct n.sku_code), count(distinct (n.sku_code, n.lot_code)), count(distinct k.category), count(distinct n.sku_code) filter (where k.category is null)
      into n_sku, n_lot, n_cat, n_nocat from lane_count_lines n left join skus k on k.code = n.sku_code where n.count_id = p_count;
    if n_sku > 2 then raise exception 'Mỗi hàng PW chỉ chứa tối đa 2 mã hàng'; end if;
    if n_sku = 2 and (n_cat <> 1 or n_nocat > 0) then raise exception 'Hai mã trong cùng một hàng PW phải cùng nhóm hàng'; end if;
    if n_lot > n_sku then raise exception 'Mỗi mã trong hàng PW chỉ chứa 1 lô'; end if;
    if exists (select 1 from lane_count_lines where count_id = p_count group by sku_code, lot_code having count(distinct exp_date) > 1 or count(distinct mfg_date) > 1) then
      raise exception 'Cùng một lô phải cùng NSX và HSD'; end if;
  end if;
end $$;

-- Đối soát: hàng PW quá 2 mã hoặc có mã chứa nhiều lô.
CREATE OR REPLACE FUNCTION public.fn_check_invariants()
 RETURNS json
 LANGUAGE sql
 STABLE
AS $function$
  select json_build_object(
    'so_khac_ton', (select count(*) from (select coalesce(s.wh, m.wh) from stock s full join
        (select wh, bin_code, sku_code, lot_code, sum(qty_change) q from stock_movements group by 1,2,3,4) m using (wh, bin_code, sku_code, lot_code)
        where coalesce(s.qty, 0) <> coalesce(m.q, 0)) t),
    'pl_nhieu_ma', (select count(*) from (select b.wh, b.lane_code from stock s join bins b on b.wh = s.wh and b.code = s.bin_code join lanes l on l.wh = b.wh and l.code = b.lane_code
        where l.zone = 'PL' group by 1,2 having count(distinct s.sku_code) > 1) t),
    'pl_sai_ma_gan', (select count(*) from stock s join bins b on b.wh = s.wh and b.code = s.bin_code join lanes l on l.wh = b.wh and l.code = b.lane_code where l.sku_code is not null and s.sku_code <> l.sku_code),
    'pw_nhieu_lo', (select count(*) from (select b.wh, b.lane_code from stock s join bins b on b.wh = s.wh and b.code = s.bin_code join lanes l on l.wh = b.wh and l.code = b.lane_code
        where l.zone = 'PW' group by 1,2 having count(distinct (s.sku_code, s.lot_code)) > 2 or count(distinct (s.sku_code, s.lot_code)) <> count(distinct s.sku_code)) t),
    'lane_sai_do_sau', (select count(*) from lanes l where l.depth <> (select count(*) from bins b where b.wh = l.wh and b.lane_code = l.code)))
$function$;
