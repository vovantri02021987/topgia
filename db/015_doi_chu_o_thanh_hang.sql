-- Đổi chữ "ô" thành "hàng" (một hàng = một ô trên sơ đồ) và "vị trí ô" thành "vị trí pallet" trong thông báo lỗi của database.
-- Chỉ đổi chữ trong thông báo, không đổi xử lý. Cùng cách làm với 010.
do $do$
declare f record; d text; n text; r record;
begin
  for f in select p.oid from pg_proc p join pg_namespace s on s.oid = p.pronamespace where s.nspname = 'public' and p.proname like 'fn\_%' loop
    d := pg_get_functiondef(f.oid); n := d;
    for r in select * from (values
  ($q$exception 'Chọn ít nhất một ô'$q$, $q$exception 'Chọn ít nhất một hàng'$q$),
  ($q$exception 'Ô % đang có phiếu đếm chờ duyệt, chưa đổi được'$q$, $q$exception 'Hàng % đang có phiếu đếm chờ duyệt, chưa đổi được'$q$),
  ($q$exception 'Dãy đã chọn không có ô nào'$q$, $q$exception 'Dãy đã chọn không có hàng nào'$q$),
  ($q$exception 'Ô % vừa có biến động tồn trong lúc đếm, quét lại ô và đếm lại'$q$, $q$exception 'Hàng % vừa có biến động tồn trong lúc đếm, quét lại hàng và đếm lại'$q$),
  ($q$exception 'Có ô đang thuộc đợt chưa chốt: %'$q$, $q$exception 'Có hàng đang thuộc đợt chưa chốt: %'$q$),
  ($q$exception 'Mỗi ô PW chỉ chứa 1 mã hàng và 1 lô'$q$, $q$exception 'Mỗi hàng PW chỉ chứa 1 mã hàng và 1 lô'$q$),
  ($q$exception 'Ô % đang có phiếu đếm chờ duyệt, chưa chuyển được'$q$, $q$exception 'Hàng % đang có phiếu đếm chờ duyệt, chưa chuyển được'$q$),
  ($q$exception 'Ô % chỉ có 1 vị trí nên chưa xác định được hướng trên sơ đồ, cần cập nhật file layout'$q$, $q$exception 'Hàng % chỉ có 1 vị trí nên chưa xác định được hướng trên sơ đồ, cần cập nhật file layout'$q$),
  ($q$exception 'Ô % chỉ được chứa mã %'$q$, $q$exception 'Hàng % chỉ được chứa mã %'$q$),
  ($q$exception 'Ô % đang có đúng % vị trí ô'$q$, $q$exception 'Hàng % đang có đúng % vị trí pallet'$q$),
  ($q$exception 'Mỗi ô PL chỉ chứa tối đa 1 mã hàng (ô % đang có mã khác)'$q$, $q$exception 'Mỗi hàng PL chỉ chứa tối đa 1 mã hàng (hàng % đang có mã khác)'$q$),
  ($q$exception 'Ô % đang khóa (%), không nhận hàng'$q$, $q$exception 'Hàng % đang khóa (%), không nhận hàng'$q$),
  ($q$exception 'Ô % đang trong đợt kiểm kê %: dùng đếm mù, không sửa tồn trực tiếp'$q$, $q$exception 'Hàng % đang trong đợt kiểm kê %: dùng đếm mù, không sửa tồn trực tiếp'$q$),
  ($q$exception 'Chỉ gán mã hàng cố định cho ô PL (% không phải PL)'$q$, $q$exception 'Chỉ gán mã hàng cố định cho hàng PL (% không phải PL)'$q$),
  ($q$exception 'Mỗi ô PL chỉ chứa tối đa 1 mã hàng'$q$, $q$exception 'Mỗi hàng PL chỉ chứa tối đa 1 mã hàng'$q$),
  ($q$exception 'Trên sơ đồ không còn chỗ phía trong ô % (vướng ô khác), cần cập nhật file layout'$q$, $q$exception 'Trên sơ đồ không còn chỗ phía trong hàng % (vướng hàng khác), cần cập nhật file layout'$q$),
  ($q$exception 'Vị trí ô phải từ 1 đến % với ô %'$q$, $q$exception 'Vị trí pallet phải từ 1 đến % với hàng %'$q$),
  ($q$exception 'Khóa ô phải ghi lý do'$q$, $q$exception 'Khóa hàng phải ghi lý do'$q$),
  ($q$exception 'Số vị trí ô phải từ 1 đến 30'$q$, $q$exception 'Số vị trí pallet phải từ 1 đến 30'$q$),
  ($q$exception 'Ô % đang có phiếu đếm chờ duyệt'$q$, $q$exception 'Hàng % đang có phiếu đếm chờ duyệt'$q$),
  ($q$exception 'Ô % là khu biệt trữ, hàng mới nhập không cất vào đây'$q$, $q$exception 'Hàng % là khu biệt trữ, hàng mới nhập không cất vào đây'$q$),
  ($q$exception 'Ô % đang chứa mã hàng khác, không gán được %'$q$, $q$exception 'Hàng % đang chứa mã hàng khác, không gán được %'$q$),
  ($q$exception 'Còn % ô chờ duyệt, duyệt hoặc yêu cầu đếm lại trước khi chốt'$q$, $q$exception 'Còn % hàng chờ duyệt, duyệt hoặc yêu cầu đếm lại trước khi chốt'$q$),
  ($q$exception 'Không có ô %'$q$, $q$exception 'Không có hàng %'$q$),
  ($q$exception 'Ô % trong đợt % đã giao cho %'$q$, $q$exception 'Hàng % trong đợt % đã giao cho %'$q$),
  ($q$exception 'Trùng dòng: vị trí ô %, mã %, lô %'$q$, $q$exception 'Trùng dòng: vị trí pallet %, mã %, lô %'$q$),
  ($q$exception 'Mỗi ô PW chỉ chứa 1 mã hàng và 1 lô (ô % đang có hàng khác hoặc lô khác). Ghi đúng số lô đang có trong ô, hoặc chọn ô khác'$q$, $q$exception 'Mỗi hàng PW chỉ chứa 1 mã hàng và 1 lô (hàng % đang có hàng khác hoặc lô khác). Ghi đúng số lô đang có trong hàng, hoặc chọn hàng khác'$q$),
  ($q$exception 'Ô % đang có phiếu đếm chờ duyệt, chưa nhận hàng được'$q$, $q$exception 'Hàng % đang có phiếu đếm chờ duyệt, chưa nhận hàng được'$q$),
  ($q$exception 'Còn % ô chưa đếm xong, ghi lý do để chốt'$q$, $q$exception 'Còn % hàng chưa đếm xong, ghi lý do để chốt'$q$),
  ($q$exception 'Không có ô % trong kho %'$q$, $q$exception 'Không có hàng % trong kho %'$q$)
    ) as t(a, b) loop
      n := replace(n, r.a, r.b);
    end loop;
    if n <> d then execute n; end if;
  end loop;
end $do$;
