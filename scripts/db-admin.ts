// Tạo tài khoản quản trị đầu tiên: ADMIN_CODE, ADMIN_NAME, ADMIN_PASSWORD lấy từ biến môi trường.
import { client } from "./pg";
import { hashPassword } from "../src/lib/password";
const { ADMIN_CODE, ADMIN_NAME = "Quản trị", ADMIN_PASSWORD } = process.env;
if (!ADMIN_CODE || !ADMIN_PASSWORD || ADMIN_PASSWORD.length < 8) throw new Error("Cần ADMIN_CODE và ADMIN_PASSWORD (≥ 8 ký tự)");
const c = client(); await c.connect();
const r = await c.query("insert into users(emp_code,name,role,password_hash) values (upper($1),$2,'ADMIN',$3) on conflict (emp_code) do nothing", [ADMIN_CODE, ADMIN_NAME, hashPassword(ADMIN_PASSWORD)]);
console.log(r.rowCount ? "Đã tạo tài khoản quản trị" : "Tài khoản đã tồn tại, không đổi");
await c.end();
