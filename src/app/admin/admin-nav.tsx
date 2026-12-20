"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { adminSections } from "./admin-sections";

export function AdminNav() {
  const pathname = usePathname();
  return (
    <nav aria-label="Administration sections" className="min-w-0">
      <ul className="m-0 flex w-full max-w-full list-none gap-1 overflow-x-auto p-0 lg:grid">
        {adminSections.map((section) => {
          const active =
            section.href === "/admin"
              ? pathname === "/admin"
              : pathname.startsWith(section.href);
          return (
            <li key={section.href} className="shrink-0 lg:shrink">
              <Link
                href={section.href}
                aria-current={active ? "page" : undefined}
                className={`block rounded-lg px-3 py-2 text-sm whitespace-nowrap ${
                  active
                    ? "bg-primary font-semibold text-primary-content"
                    : "hover:bg-base-200"
                }`}
              >
                {section.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
