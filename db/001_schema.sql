create table warehouses(code text primary key, name text not null);
create table users(
  id serial primary key, emp_code text not null unique, name text not null,
  role text not null check (role in ('ADMIN','KEEPER','LEAD','DATA','QC','STAFF')),
  password_hash text not null, must_change boolean not null default true, is_active boolean not null default true,
  session_ver int not null default 1, failed int not null default 0, locked_until timestamptz);
create table role_permissions(role text not null, perm text not null, primary key(role, perm));
create table audit_logs(id bigserial primary key, at timestamptz not null default now(), actor_id int references users(id), action text not null, ref text, data jsonb);
create index on audit_logs(at desc);
create table skus(
  code text primary key check (code ~ '^[A-Z0-9][A-Z0-9._-]{0,39}$'), name text not null check (length(name) between 1 and 200),
  uom text not null default 'Cái', units_per_case int not null default 1 check (units_per_case > 0),
  cases_per_pallet int check (cases_per_pallet > 0), shelf_life_days int check (shelf_life_days > 0), is_active boolean not null default true);
create table lanes(
  wh text not null references warehouses(code), code text not null, zone text not null check (zone in ('PL','PW','QT')),
  rack text not null, no int not null, depth int not null check (depth > 0), sku_code text references skus(code),
  primary key (wh, code), check (sku_code is null or zone = 'PL'));
create table bins(
  wh text not null, code text not null, lane_code text not null, depth_no int not null, near_pillar boolean not null default false,
  gx int, gy int, primary key (wh, code), unique (wh, lane_code, depth_no), foreign key (wh, lane_code) references lanes(wh, code));
create table stock(
  wh text not null, bin_code text not null, sku_code text not null references skus(code), lot_code text not null,
  mfg_date date, exp_date date not null, qty int not null check (qty > 0),
  primary key (wh, bin_code, sku_code, lot_code), foreign key (wh, bin_code) references bins(wh, code));
create table stock_movements(
  id bigserial primary key, at timestamptz not null default now(), type text not null check (type in ('OPENING','COUNT_ADJ')),
  wh text not null, bin_code text not null, sku_code text not null, lot_code text not null,
  qty_change int not null, qty_after int not null check (qty_after >= 0), doc_ref text not null, actor_id int not null references users(id));
create index on stock_movements(wh, bin_code);
create sequence count_no_seq;
create table lane_counts(
  id bigserial primary key, doc_no text not null unique, wh text not null, lane_code text not null,
  status text not null default 'SUBMITTED' check (status in ('SUBMITTED','APPROVED','REJECTED')),
  counted_by int not null references users(id), counted_at timestamptz not null default now(),
  decided_by int references users(id), decided_at timestamptz, note text, request_id uuid not null unique,
  foreign key (wh, lane_code) references lanes(wh, code), check (decided_by is null or decided_by <> counted_by));
create unique index one_pending_count_per_lane on lane_counts(wh, lane_code) where status = 'SUBMITTED';
create index on lane_counts(wh, status, counted_at desc);
create index lane_counts_lane on lane_counts(wh, lane_code, status);
create table lane_count_lines(
  id bigserial primary key, count_id bigint not null references lane_counts(id), depth_no int not null,
  sku_code text not null references skus(code), lot_code text not null, mfg_date date, exp_date date not null, qty int not null check (qty > 0),
  unique (count_id, depth_no, sku_code, lot_code));

create function fn_immutable() returns trigger language plpgsql as $$ begin raise exception 'Sổ ghi vết không được sửa hoặc xóa'; end $$;
create trigger t_audit_immutable before update or delete or truncate on audit_logs for each statement execute function fn_immutable();
create trigger t_ledger_immutable before update or delete or truncate on stock_movements for each statement execute function fn_immutable();

insert into warehouses values ('8000', 'Kho thành phẩm 8000 – Củ Chi');
insert into role_permissions
select r, p from (values
 ('ADMIN','map.view sku.view sku.manage slot.assign label.print count.submit count.view count.approve stock.view user.manage audit.view'),
 ('KEEPER','map.view sku.view sku.manage slot.assign label.print count.submit count.view count.approve stock.view audit.view'),
 ('DATA','map.view sku.view sku.manage slot.assign label.print count.submit count.view stock.view'),
 ('LEAD','map.view sku.view label.print count.submit count.view stock.view'),
 ('QC','map.view sku.view stock.view'),
 ('STAFF','map.view sku.view count.submit')) v(r, ps), unnest(string_to_array(ps, ' ')) p;
