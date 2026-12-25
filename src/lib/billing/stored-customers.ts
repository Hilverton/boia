// Assinaturas do Stripe com cliente salvo do usuário, da mais recente para a mais antiga, no
// máximo STORED_SUBSCRIPTIONS_LIMIT. Sem "server-only" e com o cliente injetado, para testar a
// consulta; customers.ts liga isto ao admin client.

import type { createAdminClient } from "@/lib/supabase/admin";

export type StoredSubscription = { subscriptionKey: string; customerId: string };

/**
 * Teto de linhas. Cada uma pode virar uma chamada ao Stripe (status e checkout), então a
 * lista é curta de propósito.
 */
export const STORED_SUBSCRIPTIONS_LIMIT = 5;

/**
 * Linhas manuais (manual:...) ficam de fora no banco, não depois do limite: assim o teto conta
 * só assinaturas do Stripe.
 */
export async function readStoredSubscriptions(
  client: ReturnType<typeof createAdminClient>,
  userId: string,
): Promise<StoredSubscription[]> {
  const { data, error } = await client
    .from("subscriptions")
    .select("subscription_key, customer_id")
    .eq("user_id", userId)
    .not("customer_id", "is", null)
    .not("subscription_key", "like", "manual:%")
    .order("updated_at", { ascending: false })
    .limit(STORED_SUBSCRIPTIONS_LIMIT);
  if (error) throw error;

  return data
    .filter(
      (row): row is { subscription_key: string; customer_id: string } => row.customer_id !== null,
    )
    .map((row) => ({ subscriptionKey: row.subscription_key, customerId: row.customer_id }));
}

/**
 * Faturas estornadas (revoked_order_ids) de todas as linhas do usuário, manuais incluídas. Não tem
 * o teto de 5: a lista é de faturas, não de assinaturas consultadas no Stripe.
 */
export async function readRevokedInvoiceIds(
  client: ReturnType<typeof createAdminClient>,
  userId: string,
): Promise<string[]> {
  const { data, error } = await client
    .from("subscriptions")
    .select("revoked_order_ids")
    .eq("user_id", userId);
  if (error) throw error;

  return [...new Set(data.flatMap((row) => row.revoked_order_ids))];
}
