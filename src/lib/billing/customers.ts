import "server-only";

import { createAdminClient } from "@/lib/supabase/admin";

import { readStoredSubscriptions, type StoredSubscription } from "./stored-customers.ts";

/**
 * Assinaturas do Stripe com cliente salvo do usuário, da mais recente para a mais antiga
 * (no máximo 5; ver stored-customers.ts). Lê com o admin client, porque a linha pode ter sido
 * gravada pelo webhook.
 */
export function storedSubscriptions(userId: string): Promise<StoredSubscription[]> {
  return readStoredSubscriptions(createAdminClient(), userId);
}
