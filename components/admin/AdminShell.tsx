"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { ADMIN_NAV_SECTIONS, isNavItemActive } from "@/lib/admin-navigation";

type AdminShellProps = {
  children: React.ReactNode;
};

export default function AdminShell({ children }: AdminShellProps) {
  const pathname = usePathname();

  return (
    <main className="min-h-screen bg-slate-100 text-slate-900">
      <div className="flex min-h-screen">
        <aside className="hidden w-80 shrink-0 border-r border-slate-200 bg-[#102033] px-5 py-6 text-white lg:flex lg:flex-col">
          <div className="rounded-2xl bg-white/10 p-4">
            <p className="text-lg font-bold">維尼車隊後台 V6</p>
            <p className="mt-1 text-xs text-slate-300">營運、後結、月結、會員整合管理</p>
          </div>

          <nav className="mt-6 space-y-4 overflow-y-auto pr-1">
            {ADMIN_NAV_SECTIONS.map((section) => (
              <div key={section.key}>
                <p className="px-2 text-xs font-bold tracking-wide text-slate-400">{section.label}</p>
                <div className="mt-2 space-y-1">
                  {section.items.map((item) => {
                    const active = isNavItemActive(pathname, item);
                    if (item.disabled) {
                      return (
                        <span
                          key={`${section.key}:${item.href}:${item.label}`}
                          className="block rounded-xl px-3 py-2 text-sm text-slate-500"
                        >
                          {item.label}（規劃中）
                        </span>
                      );
                    }

                    return (
                      <Link
                        key={`${section.key}:${item.href}:${item.label}`}
                        href={item.href}
                        className={`block rounded-xl px-3 py-2 text-sm font-medium transition ${
                          active
                            ? "bg-cyan-500 text-white"
                            : "text-slate-300 hover:bg-white/10 hover:text-white"
                        }`}
                      >
                        {item.label}
                      </Link>
                    );
                  })}
                </div>
              </div>
            ))}
          </nav>

          <div className="mt-auto rounded-2xl border border-white/10 bg-white/5 p-4 text-xs text-slate-300">
            正式帳務與封存仍採安全閘門，需先預覽、核對與人工確認。
          </div>
        </aside>

        <section className="min-w-0 flex-1">
          <header className="sticky top-0 z-10 border-b border-slate-200 bg-white/95 px-4 py-3 backdrop-blur lg:hidden">
            <div className="flex items-center justify-between gap-3">
              <div>
                <p className="text-sm font-bold text-slate-900">維尼車隊後台 V6</p>
                <p className="text-xs text-slate-500">已保留原網址相容性</p>
              </div>
              <Link
                href="/"
                className="rounded-lg border border-slate-200 px-3 py-1.5 text-xs font-semibold text-slate-700"
              >
                回總覽
              </Link>
            </div>
          </header>

          {children}
        </section>
      </div>
    </main>
  );
}
