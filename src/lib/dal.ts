import "server-only";

import { cache } from "react";
import { redirect } from "next/navigation";

import { createClient } from "@/lib/supabase/server";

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
