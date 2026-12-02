"use client";

import { useCallback, useEffect, useMemo, useState } from "react";
import AdminPageHeader from "@/components/admin/AdminPageHeader";
import AdminShell from "@/components/admin/AdminShell";
import AdminStatCard from "@/components/admin/AdminStatCard";

type Archive = {
  id?: string;
  month?: string;
  archived?: boolean;
  verified?: boolean;
  archiveSpreadsheetId?: string;
  spreadsheetId?: string;
  archiveSpreadsheetName?: string;
  spreadsheetName?: string;
  archiveUrl?: string;
  reportUrl?: string;
};

type ArchiveResponse = {
  success?: boolean;
  months?: Archive[];
  message?: string;
};

type CheckItem = {
  id: string;
  label: string;
  expected?: string;
  actual?: string;
  status: "ok" | "warn" | "blocked";
};

type MonthCounts = {
  targetMonthRows: number;
  nextMonthRows: number;
  unknownRows: number;
  duplicateCandidates: number;
};

type RolloverResponse = {
  success?: boolean;
  action?: "preview" | "verify" | "execute" | "recover";
  operationId?: string;
  month?: string;
  nextMonth?: string;
  message?: string;
  requiredConfirmation?: string;
  checks?: CheckItem[];
  warnings?: string[];
  monthCounts?: MonthCounts;
  dashboardSummary?: {
    sheetName?: string;
    todayCount?: number;
    monthCount?: number;
    totalRows?: number;
  };
};

const LIVE_ID = "1bYKuBjuLJQGBk7Bu-daOxrlITXxojB63zRACXCqj2Ew";
const BACKUP_11_ID = "1Nti983_96j-LzvQn3h1mCDJST04DRN3stlqDtkYRrRU";
const TARGET_MONTH = "2026-11";
const NEXT_MONTH = "2026-12";

function getCurrentTaipeiMonthKey() {
  return new Intl.DateTimeFormat("en-CA", {
    timeZone: "Asia/Taipei",
    year: "numeric",
    month: "2-digit",
  }).format(new Date());
}

function formatMonthLabel(month: string) {
  const match = /^(\d{4})-(\d{2})$/.exec(month);
  if (!match) return month;
  return `${Number(match[1])} 年 ${Number(match[2])} 月`;
}

function safeSheetUrl(value: string | undefined, fallbackId?: string) {
  if (value) {
    try {
      const parsed = new URL(value);
      if (
        parsed.protocol === "https:" &&
        parsed.hostname === "docs.google.com" &&
        parsed.pathname.startsWith("/spreadsheets/d/")
      ) {
        return parsed.toString();
      }
    } catch {
      // Use the recorded spreadsheet ID instead.
    }
  }
  const id = fallbackId || "";
  return /^[A-Za-z0-9_-]{20,}$/.test(id)
    ? `https://docs.google.com/spreadsheets/d/${id}/edit`
    : null;
}

function statusClass(status: CheckItem["status"]) {
  if (status === "ok") return "bg-emerald-100 text-emerald-700";
  if (status === "warn") return "bg-amber-100 text-amber-700";
  return "bg-red-100 text-red-700";
}

export default function MonthlyClosePage() {
  const [archives, setArchives] = useState<Archive[]>([]);
  const [loading, setLoading] = useState(false);
  const [loaded, setLoaded] = useState(false);
  const [error, setError] = useState("");
  const [monthKeyword, setMonthKeyword] = useState("");
  const [statusFilter, setStatusFilter] = useState<"all" | "archived" | "pending">("all");

  const [rolloverBusy, setRolloverBusy] = useState(false);
  const [rolloverResult, setRolloverResult] = useState<RolloverResponse | null>(null);
  const [rolloverError, setRolloverError] = useState("");
  const [confirmationInput, setConfirmationInput] = useState("");

  const loadArchives = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const response = await fetch("/api/report-archives", {
        cache: "no-store",
        credentials: "same-origin",
      });
      if (!response.ok) throw new Error(`讀取失敗（HTTP ${response.status}）`);
      const data = (await response.json()) as ArchiveResponse;
      if (!data.success || !Array.isArray(data.months)) {
        throw new Error(data.message || "伺服器未回傳正確的封存清單");
      }
      setArchives(data.months.filter((item) => item.id !== "init"));
      setLoaded(true);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "無法讀取歷史封存");
    } finally {
      setLoading(false);
    }
  }, []);

  const callRollover = useCallback(
    async (action: "preview" | "verify" | "execute" | "recover") => {
      setRolloverBusy(true);
      setRolloverError("");
      try {
        const response = await fetch("/api/archive-month", {
          method: "POST",
          cache: "no-store",
          headers: {
            "Content-Type": "application/json",
            Accept: "application/json",
          },
          body: JSON.stringify({
            action,
            month: TARGET_MONTH,
            nextMonth: NEXT_MONTH,
            operationId:
              rolloverResult?.operationId ||
              `rollover-${TARGET_MONTH}-to-${NEXT_MONTH}`,
            confirmation: confirmationInput,
            executeNow: action === "execute",
          }),
        });

        const result = (await response.json()) as RolloverResponse;
        if (!response.ok || !result.success) {
          throw new Error(result.message || `換月流程錯誤（HTTP ${response.status}）`);
        }

        setRolloverResult(result);

        if (action === "execute") {
          await loadArchives();
        }
      } catch (cause) {
        setRolloverError(cause instanceof Error ? cause.message : "換月流程失敗");
      } finally {
        setRolloverBusy(false);
      }
    },
    [confirmationInput, loadArchives, rolloverResult?.operationId]
  );

  useEffect(() => {
    document.title = "每月報表管理中心｜車隊後台";
  }, []);

  const filteredArchives = useMemo(() => {
    return archives.filter((entry) => {
      const month = String(entry.month || entry.id || "").trim();
      if (monthKeyword.trim() && !month.includes(monthKeyword.trim())) {
        return false;
      }

      if (statusFilter === "archived") {
        return entry.archived === true;
      }

      if (statusFilter === "pending") {
        return entry.archived !== true;
      }

      return true;
    });
  }, [archives, monthKeyword, statusFilter]);

  const archivedCount = archives.filter((item) => item.archived === true).length;
  const pendingCount = archives.length - archivedCount;
  const workingMonth = getCurrentTaipeiMonthKey();
  const pendingArchiveMonth = TARGET_MONTH;
  const isPendingMonthArchived = archives.some((item) => item.archived === true && String(item.month || item.id || "") === pendingArchiveMonth);

  const liveSheetUrl = safeSheetUrl(undefined, LIVE_ID);
  const backupSheetUrl = safeSheetUrl(undefined, BACKUP_11_ID);

  const requiredConfirmation =
    rolloverResult?.requiredConfirmation || `確認換月${TARGET_MONTH}到${NEXT_MONTH}`;

  return (
    <AdminShell>
      <div className="mx-auto max-w-7xl px-4 py-6 md:px-8">
        <AdminPageHeader
          section="每月報表管理"
          title="11 月 -> 12 月安全換月中心"
          description="先執行唯讀預覽與驗證；正式執行需管理員明確確認且後端執行閘門啟用。"
          actions={
            <button
              type="button"
              onClick={() => void loadArchives()}
              disabled={loading}
              className="rounded-xl bg-cyan-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {loading ? "查詢中…" : "查詢歷史封存"}
            </button>
          }
        />

        <section className="grid gap-4 sm:grid-cols-2 xl:grid-cols-4">
          <AdminStatCard label="正式工作報表 ID" value={LIVE_ID.slice(0, 10) + "..."} note="維持原 Spreadsheet ID，不可切換主檔" />
          <AdminStatCard label="11 月備份 ID" value={BACKUP_11_ID.slice(0, 10) + "..."} note="用於歷史封存與驗證" tone="good" />
          <AdminStatCard label="歷史封存筆數" value={`${archivedCount} 月`} note="reportArchives archived=true" tone="good" />
          <AdminStatCard label="待確認月份" value={`${pendingCount} 月`} note="尚未封存或待驗證" tone={pendingCount > 0 ? "warn" : "good"} />
        </section>

        <section className="mt-5 grid gap-4 lg:grid-cols-3">
          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-medium text-slate-500">目前工作月份</p>
            <h2 className="mt-2 text-2xl font-bold text-slate-900">{formatMonthLabel(workingMonth)}</h2>
            <p className="mt-2 text-sm text-emerald-700">目前作業中的正式報表月份（不代表待封存月份已完成）。</p>
            {liveSheetUrl ? (
              <a
                href={liveSheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex rounded-xl border border-cyan-200 bg-cyan-50 px-4 py-2 text-sm font-semibold text-cyan-700"
              >
                開啟正式工作表
              </a>
            ) : null}
          </article>

          <article className="rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
            <p className="text-sm font-medium text-slate-500">待封存月份</p>
            <h2 className="mt-2 text-2xl font-bold text-slate-900">{formatMonthLabel(pendingArchiveMonth)}</h2>
            <p className="mt-2 text-sm text-slate-600">
              {isPendingMonthArchived
                ? "該月份已標記封存完成；請改以歷史報表查詢。"
                : "尚未完成封存，正式換月仍維持停用。"}
            </p>
            {backupSheetUrl ? (
              <a
                href={backupSheetUrl}
                target="_blank"
                rel="noopener noreferrer"
                className="mt-4 inline-flex rounded-xl border border-slate-200 bg-slate-50 px-4 py-2 text-sm font-semibold text-slate-700"
              >
                開啟 11 月備份
              </a>
            ) : null}
          </article>

          <article className="rounded-2xl border border-amber-200 bg-amber-50 p-5 shadow-sm">
            <p className="text-sm font-medium text-amber-800">已封存月份</p>
            <h2 className="mt-2 text-2xl font-bold text-amber-900">{archivedCount} 月</h2>
            <p className="mt-2 text-sm text-amber-800">正式執行仍預設停用；需管理員明確確認與後端執行閘門同時成立。</p>
            <button
              type="button"
              disabled
              className="mt-4 inline-flex cursor-not-allowed rounded-xl bg-slate-300 px-4 py-2 text-sm font-semibold text-slate-600"
            >
              正式換月（待你明確確認）
            </button>
          </article>
        </section>

        <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <h2 className="text-lg font-bold text-slate-900">安全流程控制</h2>
          <p className="mt-1 text-sm text-slate-500">先預覽，再驗證；如中途失敗可釋放鎖並進入恢復。</p>

          <div className="mt-4 flex flex-wrap gap-3">
            <button
              type="button"
              onClick={() => void callRollover("preview")}
              disabled={rolloverBusy}
              className="rounded-xl bg-cyan-600 px-4 py-2 text-sm font-semibold text-white disabled:opacity-50"
            >
              {rolloverBusy ? "執行中…" : "1) 唯讀預覽"}
            </button>

            <button
              type="button"
              onClick={() => void callRollover("verify")}
              disabled={rolloverBusy}
              className="rounded-xl border border-cyan-300 bg-cyan-50 px-4 py-2 text-sm font-semibold text-cyan-700 disabled:opacity-50"
            >
              2) 安全驗證
            </button>

            <button
              type="button"
              onClick={() => void callRollover("recover")}
              disabled={rolloverBusy}
              className="rounded-xl border border-amber-300 bg-amber-50 px-4 py-2 text-sm font-semibold text-amber-800 disabled:opacity-50"
            >
              異常恢復（釋放鎖）
            </button>
          </div>

          <div className="mt-4">
            <label className="block text-sm font-medium text-slate-700">正式執行確認文字</label>
            <input
              value={confirmationInput}
              onChange={(event) => setConfirmationInput(event.target.value)}
              placeholder={requiredConfirmation}
              className="mt-1 w-full rounded-xl border border-slate-200 px-4 py-2 text-sm outline-none focus:border-cyan-500"
            />
            <p className="mt-2 text-xs text-slate-500">
              正式執行需輸入：{requiredConfirmation}。目前按鈕保持停用，等待你明確下令後才會啟用。
            </p>
          </div>

          {rolloverError ? (
            <p className="mt-4 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{rolloverError}</p>
          ) : null}

          {rolloverResult ? (
            <div className="mt-4 space-y-3 rounded-xl border border-slate-200 bg-slate-50 p-4">
              <p className="text-sm font-semibold text-slate-900">目前階段：{rolloverResult.action || "-"}</p>
              <p className="text-xs text-slate-600">operationId：{rolloverResult.operationId || "-"}</p>
              <p className="text-xs text-slate-600">{rolloverResult.message || "已取得流程結果。"}</p>

              {rolloverResult.monthCounts ? (
                <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-4">
                  <div className="rounded-lg bg-white p-3 text-xs">11 月列數：{rolloverResult.monthCounts.targetMonthRows}</div>
                  <div className="rounded-lg bg-white p-3 text-xs">12 月列數：{rolloverResult.monthCounts.nextMonthRows}</div>
                  <div className="rounded-lg bg-white p-3 text-xs">不明日期列：{rolloverResult.monthCounts.unknownRows}</div>
                  <div className="rounded-lg bg-white p-3 text-xs">疑似重複列：{rolloverResult.monthCounts.duplicateCandidates}</div>
                </div>
              ) : null}

              {rolloverResult.checks && rolloverResult.checks.length > 0 ? (
                <div className="overflow-x-auto">
                  <table className="w-full min-w-[760px] text-left text-xs">
                    <thead>
                      <tr className="border-b border-slate-200 text-slate-500">
                        <th className="px-2 py-2">檢查項目</th>
                        <th className="px-2 py-2">預期</th>
                        <th className="px-2 py-2">實際</th>
                        <th className="px-2 py-2">狀態</th>
                      </tr>
                    </thead>
                    <tbody>
                      {rolloverResult.checks.map((item) => (
                        <tr key={item.id} className="border-b border-slate-100">
                          <td className="px-2 py-2 font-medium text-slate-800">{item.label}</td>
                          <td className="px-2 py-2 text-slate-600">{item.expected || "-"}</td>
                          <td className="px-2 py-2 text-slate-600">{item.actual || "-"}</td>
                          <td className="px-2 py-2">
                            <span className={`rounded-full px-2 py-1 font-semibold ${statusClass(item.status)}`}>
                              {item.status}
                            </span>
                          </td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
              ) : null}

              {rolloverResult.warnings && rolloverResult.warnings.length > 0 ? (
                <ul className="list-disc space-y-1 pl-5 text-xs text-amber-800">
                  {rolloverResult.warnings.map((warning, index) => (
                    <li key={`${warning}-${index}`}>{warning}</li>
                  ))}
                </ul>
              ) : null}
            </div>
          ) : null}
        </section>

        <section className="mt-5 rounded-2xl border border-slate-200 bg-white p-5 shadow-sm">
          <div className="flex flex-col gap-3 md:flex-row md:items-center md:justify-between">
            <div>
              <h2 className="text-lg font-bold text-slate-900">歷史封存清單</h2>
              <p className="mt-1 text-sm text-slate-500">提供月份搜尋與狀態篩選，僅查詢不執行變更。</p>
            </div>

            <div className="flex flex-col gap-3 sm:flex-row">
              <input
                value={monthKeyword}
                onChange={(event) => setMonthKeyword(event.target.value)}
                placeholder="搜尋月份，例如 2026-11"
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm outline-none focus:border-cyan-500"
              />

              <select
                value={statusFilter}
                onChange={(event) => setStatusFilter(event.target.value as "all" | "archived" | "pending")}
                className="rounded-xl border border-slate-200 px-4 py-2 text-sm outline-none focus:border-cyan-500"
              >
                <option value="all">全部狀態</option>
                <option value="archived">已封存</option>
                <option value="pending">待處理</option>
              </select>
            </div>
          </div>

          {error ? (
            <p role="alert" className="mt-3 rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">
              {error}
            </p>
          ) : null}

          {loaded ? (
            filteredArchives.length === 0 ? (
              <p className="mt-4 text-sm text-slate-500">目前沒有符合條件的歷史月份。</p>
            ) : (
              <div className="mt-4 overflow-x-auto">
                <table className="w-full min-w-[700px] text-left text-sm">
                  <thead>
                    <tr className="border-b border-slate-200 text-slate-500">
                      <th className="px-3 py-2 font-semibold">月份</th>
                      <th className="px-3 py-2 font-semibold">封存狀態</th>
                      <th className="px-3 py-2 font-semibold">驗證狀態</th>
                      <th className="px-3 py-2 font-semibold">歷史副本</th>
                    </tr>
                  </thead>
                  <tbody>
                    {filteredArchives.map((entry, index) => {
                      const id = entry.archiveSpreadsheetId || entry.spreadsheetId;
                      const url = safeSheetUrl(entry.archiveUrl || entry.reportUrl, id);
                      return (
                        <tr key={`${entry.id || entry.month || "month"}-${index}`} className="border-b border-slate-100">
                          <td className="px-3 py-3">{entry.month || entry.id || "未命名"}</td>
                          <td className="px-3 py-3">
                            <span
                              className={`rounded-full px-2.5 py-1 text-xs font-semibold ${
                                entry.archived ? "bg-emerald-100 text-emerald-700" : "bg-amber-100 text-amber-700"
                              }`}
                            >
                              {entry.archived ? "已封存" : "待確認"}
                            </span>
                          </td>
                          <td className="px-3 py-3">{entry.verified ? "已驗證" : "未驗證"}</td>
                          <td className="px-3 py-3">
                            {url ? (
                              <a href={url} target="_blank" rel="noopener noreferrer" className="font-semibold text-cyan-700 hover:underline">
                                開啟副本
                              </a>
                            ) : (
                              "無連結"
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            )
          ) : (
            <p className="mt-4 text-sm text-slate-500">尚未查詢封存清單。</p>
          )}
        </section>

        <section className="mt-5 rounded-2xl border border-amber-200 bg-amber-50 p-5">
          <h2 className="text-lg font-bold text-amber-900">換月前安全檢查</h2>
          <ul className="mt-3 list-disc space-y-1 pl-5 text-sm text-amber-900">
            <li>先確認 2026-11 交易完整且不含 2026-12 訂單。</li>
            <li>日期不明、混合月份、疑似重複交易必須阻擋。</li>
            <li>保留原 Spreadsheet ID、公式、格式與下拉選單。</li>
            <li>正式封存前必須先預覽、比對、驗證並由管理員確認影響範圍。</li>
          </ul>
        </section>
      </div>
    </AdminShell>
  );
}
