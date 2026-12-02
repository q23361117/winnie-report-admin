export type AdminNavItem = {
  label: string;
  href: string;
  exact?: boolean;
  disabled?: boolean;
};

export type AdminNavSection = {
  key: string;
  label: string;
  items: AdminNavItem[];
};

export const ADMIN_NAV_SECTIONS: AdminNavSection[] = [
  {
    key: "overview",
    label: "營運總覽",
    items: [{ label: "營運總覽", href: "/", exact: true }],
  },
  {
    key: "dispatch-finance",
    label: "調度與財務",
    items: [
      { label: "月份查詢與統計", href: "/analytics" },
      { label: "司機費與調度資料", href: "/driver-fees" },
    ],
  },
  {
    key: "monthly",
    label: "每月報表管理",
    items: [
      { label: "月結與封存管理", href: "/monthly-close" },
      { label: "歷史報表查詢", href: "/analytics" },
    ],
  },
  {
    key: "postpaid",
    label: "後結帳務",
    items: [
      { label: "後結客戶列表", href: "/postpaid" },
      { label: "後結核帳與通知", href: "/postpaid/reconcile" },
    ],
  },
  {
    key: "member-credit",
    label: "會員與乘車金",
    items: [
      { label: "會員管理", href: "/members" },
      { label: "集點紀錄", href: "/points" },
      { label: "乘車金管理", href: "/credits" },
    ],
  },
  {
    key: "system",
    label: "系統管理",
    items: [
      { label: "系統狀態與同步紀錄", href: "/", disabled: true },
      { label: "LINE 綁定與審核", href: "/postpaid/bind-line" },
    ],
  },
];

export function isNavItemActive(pathname: string, item: AdminNavItem) {
  if (item.exact) {
    return pathname === item.href;
  }

  if (item.href === "/") {
    return pathname === "/";
  }

  return pathname === item.href || pathname.startsWith(`${item.href}/`);
}
