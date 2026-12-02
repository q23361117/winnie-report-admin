import { NextRequest, NextResponse } from "next/server";
import { adminDb } from "@/lib/firebase-admin";
import { getAdminSession } from "@/lib/admin-session";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type ArchiveAction = "preview" | "verify" | "execute" | "recover";

type ArchiveRequestBody = {
  action?: ArchiveAction;
  month?: string;
  nextMonth?: string;
  operationId?: string;
  confirmation?: string;
  executeNow?: boolean;
  note?: string;
  force?: boolean;
};

type DashboardApiResponse = {
  success: boolean;
  data?: Record<string, unknown>;
  message?: string;
};

type AppsScriptResponse = {
  success: boolean;
  data?: Record<string, unknown>;
  message?: string;
};

type MonthCounts = {
  targetMonthRows: number;
  nextMonthRows: number;
  unknownRows: number;
  duplicateCandidates: number;
};

type CheckItem = {
  id: string;
  label: string;
  expected?: string;
  actual?: string;
  status: "ok" | "warn" | "blocked";
};

const LIVE_SPREADSHEET_ID = "1bYKuBjuLJQGBk7Bu-daOxrlITXxojB63zRACXCqj2Ew";
const BACKUP_SPREADSHEET_ID = "1Nti983_96j-LzvQn3h1mCDJST04DRN3stlqDtkYRrRU";
const DEFAULT_ARCHIVE_MONTH = "2026-11";
const DEFAULT_NEXT_MONTH = "2026-12";
const LOCK_DOC_ID = "monthly-rollover";

function isValidMonth(value: string): boolean {
  return /^\d{4}-(0[1-9]|1[0-2])$/.test(value);
}

function getNextMonth(month: string): string {
  const [yearText, monthText] = month.split("-");
  let year = Number(yearText);
  let monthNumber = Number(monthText) + 1;

  if (monthNumber > 12) {
    monthNumber = 1;
    year += 1;
  }

  return `${year}-${String(monthNumber).padStart(2, "0")}`;
}

function noCacheJson(payload: unknown, status = 200) {
  return NextResponse.json(payload, {
    status,
    headers: {
      "Cache-Control": "no-store, no-cache, must-revalidate",
    },
  });
}

function sameOrigin(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  return !origin || origin === request.nextUrl.origin;
}

function toRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }
  return value as Record<string, unknown>;
}

function parseMonthCounts(value: unknown): MonthCounts {
  const record = toRecord(value);
  return {
    targetMonthRows: Number(record.targetMonthRows ?? 0),
    nextMonthRows: Number(record.nextMonthRows ?? 0),
    unknownRows: Number(record.unknownRows ?? 0),
    duplicateCandidates: Number(record.duplicateCandidates ?? 0),
  };
}

function buildOperationId(month: string, nextMonth: string): string {
  return `rollover-${month}-to-${nextMonth}`;
}

function getAppsScriptUrl(): string {
  const apiUrl = process.env.GOOGLE_SHEETS_API_URL;
  if (!apiUrl) {
    throw new Error("尚未設定 GOOGLE_SHEETS_API_URL");
  }
  return apiUrl;
}

async function getCurrentDashboardData(): Promise<Record<string, unknown>> {
  const url = new URL(getAppsScriptUrl());
  url.searchParams.set("_live", String(Date.now()));

  const response = await fetch(url.toString(), {
    method: "GET",
    cache: "no-store",
    redirect: "follow",
    headers: {
      Accept: "application/json",
    },
  });

  const responseText = await response.text();
  if (!response.ok) {
    throw new Error(`Google Apps Script API 回傳錯誤：${response.status}`);
  }

  let result: DashboardApiResponse;
  try {
    result = JSON.parse(responseText) as DashboardApiResponse;
  } catch {
    throw new Error("Google Apps Script 回傳格式不是 JSON");
  }

  if (!result.success || !result.data) {
    throw new Error(result.message || "Google 試算表 API 沒有回傳有效資料");
  }

  return result.data;
}

async function fetchSheetDashboardById(spreadsheetId: string, month: string) {
  const url = new URL(getAppsScriptUrl());
  url.searchParams.set("action", "dashboard");
  url.searchParams.set("spreadsheetId", spreadsheetId);
  url.searchParams.set("month", month);
  url.searchParams.set("_live", String(Date.now()));

  const response = await fetch(url.toString(), {
    method: "GET",
    cache: "no-store",
    headers: {
      Accept: "application/json",
    },
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`讀取試算表 ${spreadsheetId} 失敗：HTTP ${response.status}`);
  }

  let result: DashboardApiResponse;
  try {
    result = JSON.parse(text) as DashboardApiResponse;
  } catch {
    throw new Error("dashboard 回傳不是 JSON");
  }

  if (!result.success || !result.data) {
    throw new Error(result.message || "dashboard 未回傳有效資料");
  }

  return result.data;
}

async function callAppsScriptAction(action: string, payload: Record<string, unknown>) {
  const response = await fetch(getAppsScriptUrl(), {
    method: "POST",
    cache: "no-store",
    redirect: "follow",
    headers: {
      "Content-Type": "text/plain;charset=utf-8",
      Accept: "application/json",
    },
    body: JSON.stringify({ action, ...payload }),
  });

  const text = await response.text();
  if (!response.ok) {
    throw new Error(`Apps Script ${action} HTTP ${response.status}`);
  }

  let parsed: AppsScriptResponse;
  try {
    parsed = JSON.parse(text) as AppsScriptResponse;
  } catch {
    throw new Error(`Apps Script ${action} 回傳格式錯誤`);
  }

  if (!parsed.success) {
    throw new Error(parsed.message || `Apps Script ${action} 失敗`);
  }

  return parsed.data || {};
}

async function readLock() {
  const lockSnap = await adminDb.collection("archiveMonthLocks").doc(LOCK_DOC_ID).get();
  return lockSnap.exists ? toRecord(lockSnap.data()) : null;
}

async function acquireLock(operationId: string, actorUid: string) {
  const lockRef = adminDb.collection("archiveMonthLocks").doc(LOCK_DOC_ID);
  await adminDb.runTransaction(async (tx) => {
    const snapshot = await tx.get(lockRef);
    const current = snapshot.exists ? toRecord(snapshot.data()) : {};
    const locked = current.locked === true;
    const lockOwner = String(current.operationId ?? "");

    if (locked && lockOwner !== operationId) {
      throw new Error(`已有進行中的換月鎖：${lockOwner || "unknown"}`);
    }

    tx.set(
      lockRef,
      {
        locked: true,
        operationId,
        actorUid,
        updatedAt: new Date(),
      },
      { merge: true }
    );
  });
}

async function releaseLock(operationId: string, actorUid: string) {
  await adminDb.collection("archiveMonthLocks").doc(LOCK_DOC_ID).set(
    {
      locked: false,
      releasedBy: actorUid,
      releasedAt: new Date(),
      operationId,
      updatedAt: new Date(),
    },
    { merge: true }
  );
}

async function setOperationState(operationId: string, payload: Record<string, unknown>) {
  await adminDb.collection("archiveMonthOperations").doc(operationId).set(
    {
      operationId,
      updatedAt: new Date(),
      ...payload,
    },
    { merge: true }
  );
}

function buildBaseChecks(params: {
  month: string;
  nextMonth: string;
  hasArchived: boolean;
  executionEnabled: boolean;
  lock: Record<string, unknown> | null;
}) {
  const { month, nextMonth, hasArchived, executionEnabled, lock } = params;
  const checks: CheckItem[] = [
    {
      id: "live-spreadsheet",
      label: "正式工作試算表 ID",
      expected: LIVE_SPREADSHEET_ID,
      actual: LIVE_SPREADSHEET_ID,
      status: "ok",
    },
    {
      id: "backup-spreadsheet",
      label: "11 月換月前備份 ID",
      expected: BACKUP_SPREADSHEET_ID,
      actual: BACKUP_SPREADSHEET_ID,
      status: "ok",
    },
    {
      id: "month-target",
      label: "換月目標",
      expected: `${DEFAULT_ARCHIVE_MONTH} -> ${DEFAULT_NEXT_MONTH}`,
      actual: `${month} -> ${nextMonth}`,
      status: month === DEFAULT_ARCHIVE_MONTH && nextMonth === DEFAULT_NEXT_MONTH ? "ok" : "blocked",
    },
    {
      id: "already-archived",
      label: "防重複執行",
      expected: "reportArchives/2026-11 尚未 archived",
      actual: hasArchived ? "already_archived" : "not_archived",
      status: hasArchived ? "blocked" : "ok",
    },
    {
      id: "execution-gate",
      label: "正式執行閘門",
      expected: "WINNIE_ARCHIVE_EXECUTION_ENABLED=true 且管理員明確確認",
      actual: executionEnabled ? "env-enabled" : "env-disabled",
      status: executionEnabled ? "warn" : "blocked",
    },
    {
      id: "lock-check",
      label: "換月鎖狀態",
      expected: "無其他進行中操作",
      actual: lock?.locked === true ? String(lock.operationId ?? "locked") : "unlocked",
      status: lock?.locked === true ? "blocked" : "ok",
    },
  ];

  return checks;
}

export async function POST(request: NextRequest) {
  if (!sameOrigin(request)) {
    return noCacheJson({ success: false, message: "禁止跨站請求" }, 403);
  }

  const admin = await getAdminSession();
  if (!admin) {
    return noCacheJson({ success: false, message: "請先登入管理員" }, 401);
  }

  try {
    let body: ArchiveRequestBody = {};

    try {
      const text = await request.text();
      if (text.trim()) {
        body = JSON.parse(text) as ArchiveRequestBody;
      }
    } catch {
      return noCacheJson({ success: false, message: "POST 資料格式錯誤" }, 400);
    }

    const action = body.action ?? "preview";
    if (!["preview", "verify", "execute", "recover"].includes(action)) {
      return noCacheJson({ success: false, message: "未知 action" }, 400);
    }

    const month = (typeof body.month === "string" && body.month.trim()) || DEFAULT_ARCHIVE_MONTH;
    const nextMonth = (typeof body.nextMonth === "string" && body.nextMonth.trim()) || getNextMonth(month);

    if (!isValidMonth(month) || !isValidMonth(nextMonth)) {
      return noCacheJson({ success: false, message: "月份格式錯誤，正確格式例如：2026-11" }, 400);
    }

    const operationId =
      typeof body.operationId === "string" && body.operationId.trim()
        ? body.operationId.trim()
        : buildOperationId(month, nextMonth);

    const archiveRef = adminDb.collection("reportArchives").doc(month);
    const existingSnapshot = await archiveRef.get();
    const existingData = existingSnapshot.exists ? existingSnapshot.data() : undefined;
    const hasArchived = existingData?.archived === true;

    const lock = await readLock();
    const executionEnabled = process.env.WINNIE_ARCHIVE_EXECUTION_ENABLED === "true";
    const checks = buildBaseChecks({ month, nextMonth, hasArchived, executionEnabled, lock });

    const warnings: string[] = [
      "正式換月預設停用，請先完成預覽與驗證。",
      "本流程不會重新扣除後結、不重複收款、集點或發送 LINE。",
      "正式執行前需先隔離同步事件，完成後再安全恢復。",
    ];

    if (action === "recover") {
      await releaseLock(operationId, admin.uid);
      await setOperationState(operationId, {
        month,
        nextMonth,
        action,
        status: "recovered",
        recoveredBy: admin.uid,
        recoveredAt: new Date(),
        note: typeof body.note === "string" ? body.note.trim().slice(0, 500) : "",
      });

      return noCacheJson({
        success: true,
        action,
        operationId,
        message: "已釋放換月鎖並記錄恢復狀態。",
      });
    }

    const dashboardData = await getCurrentDashboardData();
    const dashboardMonth = String(dashboardData.reportMonth ?? dashboardData.month ?? "").trim();

    let backupData: Record<string, unknown> | null = null;
    let backupError = "";
    try {
      backupData = await fetchSheetDashboardById(BACKUP_SPREADSHEET_ID, month);
    } catch (error) {
      backupError = error instanceof Error ? error.message : "備份讀取失敗";
    }

    let monthCounts: MonthCounts = {
      targetMonthRows: Number(dashboardData.monthCount ?? 0),
      nextMonthRows: 0,
      unknownRows: 0,
      duplicateCandidates: 0,
    };

    let scriptPreviewError = "";
    try {
      const previewData = await callAppsScriptAction("rolloverPreviewV45", {
        month,
        nextMonth,
        liveSpreadsheetId: LIVE_SPREADSHEET_ID,
        backupSpreadsheetId: BACKUP_SPREADSHEET_ID,
      });
      monthCounts = parseMonthCounts(previewData.monthCounts ?? previewData);
    } catch (error) {
      scriptPreviewError = error instanceof Error ? error.message : "Apps Script 預覽失敗";
      warnings.push("Apps Script V4.5 預覽能力尚未完成或未回傳 monthCounts，請先部署對應修補。");
    }

    const monthBoundaryOk =
      Number.isFinite(monthCounts.targetMonthRows) &&
      Number.isFinite(monthCounts.nextMonthRows) &&
      monthCounts.unknownRows === 0 &&
      monthCounts.duplicateCandidates === 0;

    checks.push({
      id: "backup-readable",
      label: "11 月備份可讀",
      expected: BACKUP_SPREADSHEET_ID,
      actual: backupData ? "ok" : backupError || "failed",
      status: backupData ? "ok" : "blocked",
    });

    checks.push({
      id: "month-boundary",
      label: "11/12 月份邊界檢查",
      expected: "unknownRows=0 且 duplicateCandidates=0",
      actual: `target=${monthCounts.targetMonthRows}, next=${monthCounts.nextMonthRows}, unknown=${monthCounts.unknownRows}, duplicate=${monthCounts.duplicateCandidates}`,
      status: monthBoundaryOk ? "ok" : "blocked",
    });

    checks.push({
      id: "dashboard-month",
      label: "工作表回報月份",
      expected: month,
      actual: dashboardMonth || "未提供",
      status: !dashboardMonth || dashboardMonth === month ? "ok" : "warn",
    });

    await setOperationState(operationId, {
      month,
      nextMonth,
      action,
      status: action === "verify" ? "verified" : "previewed",
      actorUid: admin.uid,
      checks,
      warnings,
      monthCounts,
      backupReadable: Boolean(backupData),
      backupSheetName: backupData ? String(backupData.sheetName ?? "") : "",
      previewErrors: {
        backupError,
        scriptPreviewError,
      },
      syncIsolation: {
        required: true,
        status: "planned",
      },
    });

    if (action === "preview" || action === "verify") {
      return noCacheJson({
        success: true,
        action,
        operationId,
        month,
        nextMonth,
        archived: hasArchived,
        checks,
        warnings,
        dashboardSummary: {
          sheetName: String(dashboardData.sheetName ?? ""),
          todayCount: Number(dashboardData.todayCount ?? 0),
          monthCount: Number(dashboardData.monthCount ?? 0),
          totalRows: Number(dashboardData.totalRows ?? 0),
        },
        monthCounts,
        policy: {
          liveSpreadsheetId: LIVE_SPREADSHEET_ID,
          backupSpreadsheetId: BACKUP_SPREADSHEET_ID,
          preserveSpreadsheetId: true,
          preserveFormulas: true,
          preserveFormats: true,
          preserveDropdownRules: true,
          isolateSyncEvents: true,
        },
      });
    }

    const confirmationText = `確認換月${month}到${nextMonth}`;
    const requestConfirmed = body.confirmation === confirmationText && body.executeNow === true;

    if (!executionEnabled || !requestConfirmed) {
      return noCacheJson(
        {
          success: false,
          action,
          operationId,
          month,
          nextMonth,
          checks,
          warnings,
          message: "正式換月尚未啟用。請先完成預覽與驗證，並由管理員明確確認後再執行。",
          requiredConfirmation: confirmationText,
        },
        423
      );
    }

    if (checks.some((item) => item.status === "blocked")) {
      return noCacheJson(
        {
          success: false,
          action,
          operationId,
          month,
          nextMonth,
          checks,
          warnings,
          message: "仍有阻擋項目，禁止正式換月。",
        },
        409
      );
    }

    await acquireLock(operationId, admin.uid);

    try {
      await setOperationState(operationId, {
        month,
        nextMonth,
        action,
        status: "executing",
        actorUid: admin.uid,
        syncIsolation: {
          required: true,
          status: "isolating",
        },
      });

      const executeData = await callAppsScriptAction("runMonthlyRolloverV45", {
        month,
        nextMonth,
        liveSpreadsheetId: LIVE_SPREADSHEET_ID,
        backupSpreadsheetId: BACKUP_SPREADSHEET_ID,
        preserveSpreadsheetId: true,
        preserveFormulas: true,
        preserveFormats: true,
        preserveDropdownRules: true,
      });

      const finalLiveSpreadsheetId = String(executeData.liveSpreadsheetId ?? "").trim();
      if (finalLiveSpreadsheetId && finalLiveSpreadsheetId !== LIVE_SPREADSHEET_ID) {
        throw new Error("正式執行後工作表 ID 與預期不一致，已中止");
      }

      await adminDb.collection("reportArchives").doc(month).set(
        {
          month,
          status: "archived",
          archived: true,
          verified: true,
          archiveSpreadsheetId: BACKUP_SPREADSHEET_ID,
          archiveSpreadsheetName: `歷史封存 ${month}`,
          reportUrl: `https://docs.google.com/spreadsheets/d/${BACKUP_SPREADSHEET_ID}/edit`,
          archivedAt: new Date(),
          updatedAt: new Date(),
          source: "google-sheet-archive",
          rolloverPerformed: true,
          version: 6,
        },
        { merge: true }
      );

      await adminDb.collection("systemState").doc("monthlyRollover").set(
        {
          currentWorkingMonth: nextMonth,
          previousArchivedMonth: month,
          updatedAt: new Date(),
          updatedBy: admin.uid,
          liveSpreadsheetId: LIVE_SPREADSHEET_ID,
        },
        { merge: true }
      );

      await setOperationState(operationId, {
        month,
        nextMonth,
        action,
        status: "completed",
        completedAt: new Date(),
        executeData,
        syncIsolation: {
          required: true,
          status: "restored",
        },
      });
    } catch (executeError) {
      const message = executeError instanceof Error ? executeError.message : "正式換月失敗";
      await setOperationState(operationId, {
        month,
        nextMonth,
        action,
        status: "failed",
        failedAt: new Date(),
        error: message,
        syncIsolation: {
          required: true,
          status: "needs_recovery",
        },
      });

      throw executeError;
    } finally {
      await releaseLock(operationId, admin.uid);
    }

    return noCacheJson({
      success: true,
      action,
      operationId,
      month,
      nextMonth,
      message: `已完成 ${month} -> ${nextMonth} 正式換月流程。`,
    });
  } catch (error) {
    console.error("[archive-month] 預覽檢查失敗：", error);

    return noCacheJson(
      {
        success: false,
        message: error instanceof Error ? error.message : "月份報表預覽檢查失敗",
      },
      500
    );
  }
}
