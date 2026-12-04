"use client";
import Link from "next/link";
import { usePathname } from "next/navigation";
export function Nav({ items }: { items: [string, string][] }) {
  const path = usePathname();
  return <nav>{items.map(([href, label]) => <Link key={href} href={href} prefetch={false} className={path === href ? "on" : ""}>{label}</Link>)}</nav>;
}
