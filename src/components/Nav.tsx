"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect } from "react";

/** Điện thoại: thanh thẻ cuộn ngang một hàng; đưa thẻ đang mở vào giữa khung nhìn. */
function useShowActive(path: string) {
  useEffect(() => {
    if (window.innerWidth > 700) return;
    document.querySelectorAll<HTMLElement>("header nav a.on, .tabs nav a.on").forEach((a) => a.scrollIntoView({ inline: "center", block: "nearest" }));
  }, [path]);
}
export function Nav({ items }: { items: [string, string][] }) {
  const path = usePathname(); useShowActive(path);
  return <nav>{items.map(([href, label]) => <Link key={href} href={href} prefetch={false} className={path === href ? "on" : ""}>{label}</Link>)}</nav>;
}

export type NavGroup = { name: string; items: [string, string][] };
const hit = (path: string, href: string) => path === href || (href !== "/office" && path.startsWith(href + "/"));
/** Thanh thẻ văn phòng gồm 4 nhóm chính; nhóm đang mở hiện thêm hàng thẻ con. Địa chỉ trang giữ nguyên. */
export function GroupNav({ groups }: { groups: NavGroup[] }) {
  const path = usePathname(); useShowActive(path);
  const cur = groups.find((g) => g.items.some((i) => hit(path, i[0])));
  return (<>
    <nav aria-label="Nhóm chức năng">{groups.map((g) => <Link key={g.name} href={g.items[0][0]} prefetch={false} aria-current={g === cur ? "page" : undefined} className={g === cur ? "on" : ""}>{g.name}</Link>)}</nav>
    {cur && cur.items.length > 1 && <nav className="sub" aria-label={cur.name}>{cur.items.map(([href, label]) => <Link key={href} href={href} prefetch={false} className={hit(path, href) ? "on" : ""}>{label}</Link>)}</nav>}
  </>);
}
