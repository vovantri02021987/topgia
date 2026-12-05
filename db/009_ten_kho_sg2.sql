-- Đổi tên hiển thị kho 6000 thành "Kho SG 2". Mã kho 6000 giữ nguyên (tem ô, tồn kho, nhật ký).
update warehouses set name = 'Kho SG 2' where code = '6000';
