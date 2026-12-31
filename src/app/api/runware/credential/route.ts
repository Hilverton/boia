import { NextResponse } from "next/server";
import * as z from "zod";

import { isSameOrigin } from "@/lib/auth-routes-origin";
import { requireUser } from "@/lib/dal";
import { runwareFetch, RunwareApiError } from "@/lib/runware/client";
import { createAdminClient } from "@/lib/supabase/admin";
import { logError } from "@/lib/safe-log";
import { getMessages } from "@/i18n/server";
import { apiRunwareMessages } from "@/i18n/messages/app-api-runware";

const NO_STORE = { "Cache-Control": "private, no-store" };

const credentialSchema = z.object({
  key: z
    .string()
    .trim()
    .min(8, "Chave inválida.")
    .max(256, "Chave inválida.")
    .regex(/^\S+$/, "Chave inválida."),
});

type CredentialStatus = "active" | "invalid" | "disabled";

export async function GET() {
  const t = await getMessages(apiRunwareMessages);
  const user = await requireUser();
  if (!user) {
    return NextResponse.json(
      { error: t.notAuthenticated },
      { status: 401, headers: NO_STORE },
    );
  }

  const { data, error } = await createAdminClient()
    .from("runware_credentials")
    .select("key_hint, status, last_validated_at")
    .eq("user_id", user.userId)
    .maybeSingle();

  if (error) {
    logError("runware credential: read failed", error);
  }

  const status: CredentialStatus | null =
    data && ["active", "invalid", "disabled"].includes(data.status)
      ? data.status
      : null;

  return NextResponse.json(
    {
      connected: status === "active",
      keyHint: typeof data?.key_hint === "string" ? data.key_hint : null,
      status,
    },
    { headers: NO_STORE },
  );
}

export async function POST(request: Request) {
  const t = await getMessages(apiRunwareMessages);
  const user = await requireUser();
  if (!user) {
    return NextResponse.json(
      { error: t.notAuthenticated },
      { status: 401, headers: NO_STORE },
    );
  }

  // A sibling origin of the same site still sends the cookies: check where the
  // request comes from, and refuse the types a plain HTML form can send.
  if (!isSameOrigin(request.headers)) {
    return NextResponse.json(
      { error: t.requestRefused },
      { status: 403, headers: NO_STORE },
    );
  }
  const mediaType = request.headers.get("content-type")?.split(";")[0].trim().toLowerCase();
  if (mediaType !== "application/json") {
    return NextResponse.json(
      { error: t.requestRefused },
      { status: 415, headers: NO_STORE },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: t.invalidKeyFormat },
      { status: 400, headers: NO_STORE },
    );
  }

  const parsed = credentialSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: t.invalidKeyFormat },
      { status: 400, headers: NO_STORE },
    );
  }

  const key = parsed.data.key;
  const keyHint = key.slice(-4);

  let data: unknown[];
  try {
    data = await runwareFetch(key, [
      { taskType: "accountManagement", operation: "getDetails" },
    ]);
  } catch (error) {
    if (error instanceof RunwareApiError && error.status === 401) {
      return NextResponse.json(
        { error: t.invalidKey },
        { status: 422, headers: NO_STORE },
      );
    }
    logError(
      "runware credential: validation unavailable",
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
    console.error("runware credential: invalid balance in response");
    return NextResponse.json(
      { error: t.runwareUnavailable },
      { status: 502, headers: NO_STORE },
    );
  }

  const { error: rpcError } = await createAdminClient().rpc(
    "save_runware_key",
    {
      p_user_id: user.userId,
      p_key: key,
      p_key_hint: keyHint,
    },
  );
  if (rpcError) {
    logError("runware credential: save failed", rpcError);
    return NextResponse.json(
      { error: t.credentialSaveFailed },
      { status: 500, headers: NO_STORE },
    );
  }

  const { error: updateError } = await createAdminClient()
    .from("runware_credentials")
    .update({ balance_usd: balance })
    .eq("user_id", user.userId);
  if (updateError) {
    logError("runware credential: balance update failed", updateError);
  }

  return NextResponse.json(
    { connected: true, keyHint, balance },
    { headers: NO_STORE },
  );
}

export async function DELETE(request: Request) {
  const t = await getMessages(apiRunwareMessages);
  const user = await requireUser();
  if (!user) {
    return NextResponse.json(
      { error: t.notAuthenticated },
      { status: 401, headers: NO_STORE },
    );
  }
  // No body here, so no Content-Type rule: a cross-origin DELETE is preflighted.
  if (!isSameOrigin(request.headers)) {
    return NextResponse.json(
      { error: t.requestRefused },
      { status: 403, headers: NO_STORE },
    );
  }

  const { error } = await createAdminClient()
    .from("runware_credentials")
    .delete()
    .eq("user_id", user.userId);

  if (error) {
    logError("runware credential: delete failed", error);
    return NextResponse.json(
      { error: t.credentialRemoveFailed },
      { status: 500, headers: NO_STORE },
    );
  }

  return NextResponse.json({ connected: false }, { headers: NO_STORE });
}
