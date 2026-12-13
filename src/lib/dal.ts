import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";
import { createAdminClient } from "@/lib/supabase/admin";

/** Secret source is returned so callers can persist validation metadata only for BYOK keys. */
export interface RunwareKey {
  key: string;
  source: "vault" | "dev-env";
}

export const verifySession = cache(
  async (): Promise<{ userId: string; email: string | undefined }> => {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      redirect("/login");
    }

    return { userId: user.id, email: user.email };
  }
);

export const requireUser = cache(
  async (): Promise<{ userId: string; email: string | undefined } | null> => {
    const supabase = await createClient();
    const {
      data: { user },
      error,
    } = await supabase.auth.getUser();

    if (error || !user) {
      return null;
    }

    return { userId: user.id, email: user.email };
  }
);

function devFallback(): RunwareKey | null {
  if (process.env.NODE_ENV !== "production") {
    const key = process.env.RUNWARE_API_KEY;
    if (key && key.trim() !== "") {
      return { key, source: "dev-env" };
    }
  }
  return null;
}

/** Reads the user's BYOK secret through the Vault RPC; `userId` always comes from getUser(). */
export async function getRunwareKey(userId: string): Promise<RunwareKey | null> {
  let data: string | null = null;
  let rpcError: string | null = null;

  try {
    const result = await createAdminClient().rpc("read_runware_key", {
      p_user_id: userId,
    });
    if (result.error) {
      rpcError = result.error.message;
    } else {
      data = result.data;
    }
  } catch (error) {
    console.error(
      "runware key: unexpected error",
      error instanceof Error ? error.message : "unknown",
    );
    return null;
  }

  if (rpcError) {
    if (/not found/i.test(rpcError)) {
      return devFallback();
    }
    console.error("runware key: rpc failed", rpcError);
    return null;
  }

  if (typeof data === "string" && data.trim() !== "") {
    return { key: data, source: "vault" };
  }

  return devFallback();
}
