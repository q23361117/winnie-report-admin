import { NextResponse } from "next/server";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

type DashboardApiResponse = {
  success?: boolean | string;
  成功?: boolean | string;
  data?: unknown;
  message?: string;
  訊息?: string;
  [key: string]: unknown;
};

function parseSuccess(value: DashboardApiResponse): boolean {
  if (value.success === true || value.success === "true") {
    return true;
  }

  if (value.成功 === true || value.成功 === "true") {
    return true;
  }

  return false;
}

function toRecord(value: unknown): Record<string, unknown> {
  if (!value || typeof value !== "object" || Array.isArray(value)) {
    return {};
  }

  return value as Record<string, unknown>;
}

export async function GET() {
  try {
    const apiUrl = process.env.GOOGLE_SHEETS_API_URL;

    if (!apiUrl) {
      return NextResponse.json(
        {
          success: false,
          message: "尚未設定 GOOGLE_SHEETS_API_URL",
        },
        {
          status: 500,
        }
      );
    }

    const url = new URL(apiUrl);

    // 顯式 action，避免 Apps Script 預設路由差異造成誤判。
    url.searchParams.set("action", "dashboard");

    // 避免 Apps Script / CDN 回傳舊快取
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
      console.error(
        "Google Apps Script API 錯誤：",
        response.status,
        responseText
      );

      return NextResponse.json(
        {
          success: false,
          message: `Google Apps Script API 回傳錯誤：${response.status}`,
        },
        {
          status: 502,
        }
      );
    }

    let result: DashboardApiResponse;

    try {
      result = JSON.parse(
        responseText
      ) as DashboardApiResponse;
    } catch (error) {
      console.error(
        "Google Apps Script 回傳不是 JSON：",
        responseText,
        error
      );

      return NextResponse.json(
        {
          success: false,
          message:
            "Google Apps Script 回傳格式不是 JSON",
        },
        {
          status: 502,
        }
      );
    }

    const success = parseSuccess(result);
    const payload = result.data ?? toRecord(result);

    if (!success || !payload) {
      return NextResponse.json(
        {
          success: false,
          message:
            result.message ||
            result.訊息 ||
            "Google 試算表 API 沒有回傳有效資料",
        },
        {
          status: 502,
        }
      );
    }

    return NextResponse.json(
      {
        success: true,
        data: payload,
      },
      {
        status: 200,
        headers: {
          "Cache-Control":
            "no-store, no-cache, must-revalidate, proxy-revalidate",
        },
      }
    );
  } catch (error) {
    console.error(
      "Dashboard API 代理失敗：",
      error
    );

    return NextResponse.json(
      {
        success: false,
        message:
          error instanceof Error
            ? error.message
            : "Dashboard API 代理失敗",
      },
      {
        status: 500,
      }
    );
  }
}