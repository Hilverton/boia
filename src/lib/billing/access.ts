import "server-only";

import type { User } from "@supabase/supabase-js";

import { createAdminClient } from "@/lib/supabase/admin";

import type { AccessRow, CurrentAccess } from "./plans.ts";
import { currentAccess, isConfirmedEmail, normalizeEmail } from "./plans.ts";

/**
 * Acesso pago do usuário. Lê com o admin client (a RLS de subscriptions só
 * mostra a linha do próprio usuário, e o acesso precisa também das linhas
 * sem user_id casadas por e-mail). E-mail só entra se estiver confirmado.
 */
export async function getAccess(
  user: Pick<User, "id" | "email" | "email_confirmed_at" | "confirmation_sent_at">,
  now: Date = new Date(),
): Promise<CurrentAccess> {
  const admin = createAdminClient();
  const columns = "plan, status, access_until";

  const byUser = await admin.from("subscriptions").select(columns).eq("user_id", user.id);
  if (byUser.error) throw byUser.error;
  const rows: AccessRow[] = [...byUser.data];

  const email = normalizeEmail(user.email);
  if (email && isConfirmedEmail(user)) {
    // Duas consultas separadas: o e-mail nunca entra em filtro montado como texto.
    const byEmail = await admin
      .from("subscriptions")
      .select(columns)
      .is("user_id", null)
      .eq("email", email);
    if (byEmail.error) throw byEmail.error;
    rows.push(...byEmail.data);
  }

  return currentAccess(rows, now);
}
