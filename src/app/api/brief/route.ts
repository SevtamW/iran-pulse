import { NextResponse } from "next/server";

import {
  getBrief,
  getRefreshState,
  pollBackgroundRefresh,
  startBackgroundRefresh
} from "@/lib/brief";
import { logError } from "@/lib/logger";

export const dynamic = "force-dynamic";

export async function GET(request: Request) {
  try {
    const { searchParams } = new URL(request.url);
    const refresh = searchParams.get("refresh") === "1";
    const status = searchParams.get("status") === "1";

    if (refresh) {
      const refreshState = await startBackgroundRefresh();
      return NextResponse.json({ refreshState });
    }

    if (status) {
      const result = await pollBackgroundRefresh();
      return NextResponse.json(result);
    }

    if (searchParams.get("refreshState") === "1") {
      const refreshState = await getRefreshState();
      return NextResponse.json({ refreshState });
    }

    const brief = await getBrief();

    return NextResponse.json(brief);
  } catch (error) {
    const message =
      error instanceof Error ? error.message : "Unknown error while generating the brief";

    logError("api", "Brief route failed.", {
      url: request.url,
      error: message
    });
    return NextResponse.json({ error: message }, { status: 500 });
  }
}
