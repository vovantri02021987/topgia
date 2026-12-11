-- Dãy A-01/A-03/A-05 khu PL kho SG2 (6000) chỉ có 5 ô, file sơ đồ có 6 vị trí (vị trí 1 trống):
-- vị trí 2..6 của file ↔ ô 01..05 trong app. Chỉ gán các ô khớp chính xác tên hàng ↔ SKU.
with m(lane, sku) as (values
  ('PL-A-01-01-04','02010305001'), -- Bông ngoáy tai
  ('PL-A-01-01-05','02011000025'), -- Bình giữ nhiệt 500ml
  ('PL-A-03-01-01','0201040400009'), -- Lược cá heo
  ('PL-A-03-01-04','02011000993'), -- Cốc PIO
  ('PL-A-05-01-01','02010403005'), -- Túi lọc rác
  ('PL-A-05-01-02','0201100100133') -- Bình đá 2L
)
update lanes l set sku_code = m.sku
from m
where l.wh = '6000' and l.zone = 'PL' and l.code = m.lane
  and (l.sku_code is null or l.sku_code = m.sku)
  and exists (select 1 from skus k where k.code = m.sku)
  and not exists (select 1 from stock s join bins b on b.wh = s.wh and b.code = s.bin_code
                  where b.wh = l.wh and b.lane_code = l.code and s.sku_code <> m.sku);
