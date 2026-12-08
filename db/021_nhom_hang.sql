-- Nhóm hàng (ngành hàng) cho mã hàng. Danh sách nhóm nằm trong bảng để sau này thêm/sửa không cần đổi code.
create table sku_categories(name text primary key check (length(name) between 1 and 60), sort int not null unique);
insert into sku_categories(name, sort) values
  ('Giấy ăn & giấy vệ sinh', 1), ('Khăn ướt, khăn mặt & chăm sóc cá nhân', 2), ('Gia dụng & tiện ích', 3), ('Giặt tẩy & vệ sinh nhà cửa', 4),
  ('Tã bỉm & vệ sinh trẻ em', 5), ('Mẹ và bé', 6), ('Đồ dùng trẻ em', 7), ('Vật tư in tem & thiết bị', 8), ('Quà tặng', 9);
alter table skus add column category text references sku_categories(name);
create index skus_category_idx on skus(category);

-- Gợi ý nhóm theo tên + đầu mã. Quà tặng lọc theo tên (gấu bông, thú bông, lì xì, băng đô, hộp quà...), trừ các mã giấy (giấy ăn Tết vẫn là giấy).
-- Trả null khi không đoán được: mã đó hiện là "Chưa phân nhóm" để người dùng tự chọn.
create or replace function fn_sku_auto_category(p_code text, p_name text) returns text language sql immutable as $$
  select case
    when p_name ~* 'giấy ăn|giấy vệ sinh|giấy rút|giấy baby' then 'Giấy ăn & giấy vệ sinh'
    when p_name ~* '(quà|lì xì|红包|gấu bông|thú nhồi|thú bông|vịt bông|băng đô|gối ôm)' then 'Quà tặng'
    when p_name ~* 'carton.*(mino|bịch)' then 'Giấy ăn & giấy vệ sinh'
    when p_name ~* 'thùng đá' then 'Gia dụng & tiện ích'
    when left(p_code, 6) = '020101' then 'Giấy ăn & giấy vệ sinh'
    when left(p_code, 6) in ('020102', '020103') then 'Khăn ướt, khăn mặt & chăm sóc cá nhân'
    when left(p_code, 6) in ('020010', '020104', '020110') then 'Gia dụng & tiện ích'
    when left(p_code, 6) in ('020201', '020202', '020210', '020901', '050201') then 'Giặt tẩy & vệ sinh nhà cửa'
    when left(p_code, 6) in ('020401', '020403', '020602', '020604', '020801') then 'Tã bỉm & vệ sinh trẻ em'
    when left(p_code, 6) in ('020301', '020302', '020310', '020410', '020601', '020603', '020606', '020802') then 'Mẹ và bé'
    when left(p_code, 6) in ('020402', '020803') then 'Đồ dùng trẻ em'
    when left(p_code, 6) in ('020501', '020510') then 'Vật tư in tem & thiết bị'
  end $$;

update skus set category = fn_sku_auto_category(code, name);

-- Mã mới (nạp danh mục) tự có nhóm gợi ý; sửa mã cũ không đổi nhóm đã chọn.
create or replace function trg_sku_category() returns trigger language plpgsql as $$
begin if new.category is null then new.category := fn_sku_auto_category(new.code, new.name); end if; return new; end $$;
create trigger sku_category_ins before insert on skus for each row execute function trg_sku_category();

-- Danh sách có lọc theo nhóm (p_cat: null = tất cả, '' = chưa phân nhóm) và đếm số mã theo nhóm.
drop function fn_sku_list(int, text, int);
create function fn_sku_list(p_actor int, p_q text, p_page int, p_cat text default null) returns json language plpgsql as $$
declare q text := '%' || coalesce(trim(p_q), '') || '%';
begin
  perform fn_require(p_actor, 'sku.view');
  return json_build_object(
    'total', (select count(*) from skus where (code ilike q or name ilike q or pack_spec ilike q) and (p_cat is null or coalesce(category, '') = p_cat)),
    'rows', (select coalesce(json_agg(s order by s.code), '[]') from (select * from skus where (code ilike q or name ilike q or pack_spec ilike q) and (p_cat is null or coalesce(category, '') = p_cat) order by code limit 100 offset (greatest(p_page, 1) - 1) * 100) s),
    'groups', (select coalesce(json_agg(json_build_object('name', c.name, 'n', (select count(*) from skus where category = c.name)) order by c.sort), '[]') from sku_categories c),
    'none', (select count(*) from skus where category is null));
end $$;

create function fn_sku_set_category(p_actor int, p_codes jsonb, p_cat text) returns json language plpgsql as $$
declare n int;
begin
  perform fn_require(p_actor, 'sku.manage');
  if p_cat is not null and not exists (select 1 from sku_categories where name = p_cat) then raise exception 'Không có nhóm hàng "%"', p_cat; end if;
  update skus set category = p_cat where code in (select jsonb_array_elements_text(p_codes)); get diagnostics n = row_count;
  perform fn_audit(p_actor, 'SKU_CATEGORY', null, jsonb_build_object('count', n, 'category', p_cat));
  return json_build_object('count', n);
end $$;
