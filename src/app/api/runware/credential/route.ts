import { NextResponse } from "next/server";
import * as z from "zod";

import { requireUser } from "@/lib/dal";
import { runwareFetch, RunwareApiError } from "@/lib/runware/client";
import { createAdminClient } from "@/lib/supabase/admin";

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
  const user = await requireUser();
  if (!user) {
    return NextResponse.json(
      { error: "Não autenticado." },
      { status: 401, headers: NO_STORE },
    );
  }

  const { data, error } = await createAdminClient()
    .from("runware_credentials")
    .select("key_hint, status, last_validated_at")
    .eq("user_id", user.userId)
    .maybeSingle();

  if (error) {
    console.error("runware credential: read failed", error.message);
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
  const user = await requireUser();
  if (!user) {
    return NextResponse.json(
      { error: "Não autenticado." },
      { status: 401, headers: NO_STORE },
    );
  }

  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return NextResponse.json(
      { error: "Chave inválida." },
      { status: 400, headers: NO_STORE },
    );
  }

  const parsed = credentialSchema.safeParse(body);
  if (!parsed.success) {
    return NextResponse.json(
      { error: "Chave inválida." },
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
        { error: "Chave Runware inválida." },
        { status: 422, headers: NO_STORE },
      );
    }
    console.error(
      "runware credential: validation unavailable",
      error instanceof Error ? error.message : "unknown",
    );
    return NextResponse.json(
      { error: "Runware indisponível no momento." },
      { status: 502, headers: NO_STORE },
    );
  }

  const first = data[0] as { balance?: unknown } | undefined;
  const balance = first?.balance;
  if (typeof balance !== "number" || !Number.isFinite(balance)) {
    console.error("runware credential: invalid balance in response");
    return NextResponse.json(
      { error: "Runware indisponível no momento." },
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
    console.error("runware credential: save failed", rpcError.message);
    return NextResponse.json(
      { error: "Não foi possível salvar a chave." },
      { status: 500, headers: NO_STORE },
    );
  }

  const { error: updateError } = await createAdminClient()
    .from("runware_credentials")
    .update({ balance_usd: balance })
    .eq("user_id", user.userId);
  if (updateError) {
    console.error("runware credential: balance update failed", updateError.message);
  }

  return NextResponse.json(
    { connected: true, keyHint, balance },
    { headers: NO_STORE },
  );
}

export async function DELETE() {
  const user = await requireUser();
  if (!user) {
    return NextResponse.json(
      { error: "Não autenticado." },
      { status: 401, headers: NO_STORE },
    );
  }

  const { error } = await createAdminClient()
    .from("runware_credentials")
    .delete()
    .eq("user_id", user.userId);

  if (error) {
    console.error("runware credential: delete failed", error.message);
    return NextResponse.json(
      { error: "Não foi possível remover a chave." },
      { status: 500, headers: NO_STORE },
    );
  }

  return NextResponse.json({ connected: false }, { headers: NO_STORE });
}
