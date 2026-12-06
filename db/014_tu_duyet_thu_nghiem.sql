-- Công tắc cho phép người đếm tự duyệt phiếu của mình (chỉ để chạy thử). Khi chạy thật: Cài đặt → Tài khoản → tắt công tắc.
-- Mặc định BẬT lúc chạy thử. Mỗi lần tự duyệt ghi nhật ký COUNT_SELF_APPROVE / COUNT_SELF_REJECT.
create table app_settings(key text primary key, value text not null, updated_by int references users(id), updated_at timestamptz not null default now());
insert into app_settings(key, value) values ('self_approve', 'on');
-- Ràng buộc cứng decided_by <> counted_by chặn luôn cả khi công tắc bật; việc kiểm soát chuyển sang hàm fn_count_decide.
alter table lane_counts drop constraint lane_counts_check;

create function fn_self_approve_on() returns boolean language sql stable as $$ select coalesce((select value = 'on' from app_settings where key = 'self_approve'), false) $$;
create function fn_self_approve_get(p_actor int) returns json language plpgsql stable as $$
begin
  perform fn_require(p_actor, 'count.view');
  return json_build_object('on', fn_self_approve_on(), 'canSet', fn_has(p_actor, 'user.manage'),
    'at', (select updated_at from app_settings where key = 'self_approve'), 'by', (select u.name from app_settings s join users u on u.id = s.updated_by where s.key = 'self_approve'));
end $$;
create function fn_self_approve_set(p_actor int, p_on boolean) returns json language plpgsql as $$
begin
  perform fn_require(p_actor, 'user.manage');
  update app_settings set value = case when p_on then 'on' else 'off' end, updated_by = p_actor, updated_at = now() where key = 'self_approve';
  perform fn_audit(p_actor, 'SELF_APPROVE_SET', 'self_approve', jsonb_build_object('on', p_on));
  return json_build_object('on', p_on);
end $$;

create or replace function fn_count_decide(p_actor int, p_id bigint, p_approve boolean, p_note text) returns json language plpgsql as $$
declare c lane_counts; r record; v_type text; v_changes int := 0; v_self boolean;
begin
  perform fn_require(p_actor, 'count.approve');
  select * into c from lane_counts where id = p_id;
  if c.id is null then raise exception 'Không có phiếu đếm'; end if;
  perform 1 from lanes where wh = c.wh and code = c.lane_code for update;
  select * into c from lane_counts where id = p_id for update;
  if c.status <> 'SUBMITTED' then raise exception 'Phiếu % đã được xử lý', c.doc_no; end if;
  v_self := c.counted_by = p_actor;
  if v_self and not fn_self_approve_on() then raise exception 'Người đếm không được tự duyệt phiếu của mình'; end if;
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
  perform fn_audit(p_actor, case when v_self then 'COUNT_SELF_' || case when p_approve then 'APPROVE' else 'REJECT' end when p_approve then 'COUNT_APPROVE' else 'COUNT_REJECT' end, c.doc_no, jsonb_build_object('wh', c.wh, 'changes', v_changes, 'note', p_note, 'self', v_self));
  return json_build_object('docNo', c.doc_no, 'changes', v_changes);
end $$;

-- Duyệt một lượt các ô khớp: bỏ qua phiếu của chính mình trừ khi công tắc bật.
create or replace function fn_stocktake_approve_matched(p_actor int, p_id int) returns json language plpgsql as $$
declare r record; v_n int := 0; v_own int := 0;
begin
  perform fn_require(p_actor, 'count.approve');
  for r in select count_id, counted_by from v_stocktake_lanes where stocktake_id = p_id and state = 'PENDING' and not diff order by lane_code loop
    if r.counted_by = p_actor and not fn_self_approve_on() then v_own := v_own + 1; else perform fn_count_decide(p_actor, r.count_id, true, null); v_n := v_n + 1; end if;
  end loop;
  return json_build_object('approved', v_n, 'own', v_own);
end $$;
