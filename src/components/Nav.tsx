"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
export function Nav({ items }: { items: [string, string][] }) {
  const path = usePathname();
  return <nav>{items.map(([href, label]) => <Link key={href} href={href} prefetch={false} className={path === href ? "on" : ""}>{label}</Link>)}</nav>;
}

export type NavGroup = { name: string; items: [string, string][] };
const hit = (path: string, href: string) => path === href || (href !== "/office" && path.startsWith(href + "/"));
/** Thanh thẻ văn phòng gồm 4 nhóm chính; nhóm đang mở hiện thêm hàng thẻ con. Địa chỉ trang giữ nguyên. */
export function GroupNav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname();
  const cur = groups.find((g) => g.items.some((i) => hit(path, i[0])));
  return (<>
    <nav aria-label="Nhóm chức năng">{groups.map((g) => <Link key={g.name} href={g.items[0][0]} prefetch={false} aria-current={g === cur ? "page" : undefined} className={g === cur ? "on" : ""}>{g.name}</Link>)}</nav>
    {cur && cur.items.length > 1 && <nav className="sub" aria-label={cur.name}>{cur.items.map(([href, label]) => <Link key={href} href={href} prefetch={false} className={hit(path, href) ? "on" : ""}>{label}</Link>)}</nav>}
  </>);
}
