import { NextResponse } from "next/server";

import { getRunwareKey, requireUser } from "@/lib/dal";
import { createAdminClient } from "@/lib/supabase/admin";
import { runwareFetch, RunwareApiError } from "@/lib/runware/client";
import type { RunwareAccount } from "@/types";
import { logError } from "@/lib/safe-log";
import { getMessages } from "@/i18n/server";
import { apiRunwareMessages } from "@/i18n/messages/app-api-runware";

const NO_STORE = { "Cache-Control": "private, no-store" };

async function updateCredential(
  userId: string,
  update: {
    balance_usd?: number;
    last_validated_at?: string;
    status: "active" | "invalid";
  },
) {
  try {
    const { error } = await createAdminClient()
      .from("runware_credentials")
      .update(update)
      .eq("user_id", userId);
    if (error) {
      logError("runware account: credential update failed", error);
    }
  } catch (error) {
    logError(
      "runware account: credential update failed",
      error,
    );
  }
}

export async function GET() {
  const t = await getMessages(apiRunwareMessages);
  const user = await requireUser();
  if (!user) {
    return NextResponse.json(
      { error: t.notAuthenticated },
      { status: 401, headers: NO_STORE },
    );
  }

  const credential = await getRunwareKey(user.userId);
  if (!credential) {
    return NextResponse.json(
      { error: t.noKeyConfigured },
      { status: 404, headers: NO_STORE },
    );
  }

  let data: unknown[];
  try {
    data = await runwareFetch(credential.key, [
      { taskType: "accountManagement", operation: "getDetails" },
    ]);
  } catch (error) {
    if (error instanceof RunwareApiError && error.status === 401) {
      if (credential.source === "vault") {
        await updateCredential(user.userId, { status: "invalid" });
      }
      return NextResponse.json(
        { error: t.invalidKey },
        { status: 422, headers: NO_STORE },
      );
    }
    logError(
      "runware account: unavailable",
      error,
    );
    return NextResponse.json(
      { error: t.runwareUnavailable },
      { status: 502, headers: NO_STORE },
    );
  }

  const first = data[0] as { balance?: unknown } | undefined;
  const balance = first?.balance;
  if (typeof balance !== "number" || !Number.isFinite(balance)) {
    console.error("runware account: invalid balance in response");
    return NextResponse.json(
      { error: t.runwareUnavailable },
      { status: 502, headers: NO_STORE },
    );
  }

  if (credential.source === "vault") {
    await updateCredential(user.userId, {
      balance_usd: balance,
      last_validated_at: new Date().toISOString(),
      status: "active",
    });
  }

  const body: RunwareAccount = { balance };
  return NextResponse.json(body, { headers: NO_STORE });
}
