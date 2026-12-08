-- Duyệt tất cả phiếu kiểm đếm đang chờ của một kho. Mỗi phiếu là một khối con riêng: phiếu nào lỗi
-- (người đếm tự duyệt khi công tắc tắt, tồn hệ thống đã đổi, v.v.) thì bỏ qua và ghi lý do, các phiếu khác vẫn được duyệt.
create or replace function fn_count_approve_all(p_actor int, p_wh text) returns json language plpgsql as $$
declare c record; ok int := 0; skipped json[] := '{}'; r json; v_total int;
begin
  perform fn_require(p_actor, 'count.approve');
  select count(*) into v_total from lane_counts where wh = p_wh and status = 'SUBMITTED';
  for c in select id, doc_no from lane_counts where wh = p_wh and status = 'SUBMITTED' order by id loop
    begin
      perform fn_count_decide(p_actor, c.id, true, '');
      ok := ok + 1;
    exception when others then
      skipped := skipped || json_build_object('docNo', c.doc_no, 'reason', sqlerrm);
    end;
  end loop;
  perform fn_audit(p_actor, 'COUNT_APPROVE_ALL', p_wh, jsonb_build_object('wh', p_wh, 'total', v_total, 'approved', ok, 'skipped', coalesce(array_length(skipped, 1), 0)));
  return json_build_object('total', v_total, 'approved', ok, 'skipped', to_json(skipped));
end $$;
