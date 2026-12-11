-- Corrige a limpeza do segredo no Vault.
-- A 0001 chamava vault.delete_secret(uuid), que NÃO existe nesta versão do Vault
-- ("function vault.delete_secret(uuid) does not exist"), quebrando o DELETE de
-- runware_credentials e, em cascade, o DELETE do usuário.
-- Segredos do Vault são linhas em vault.secrets; removemos a linha diretamente.

create or replace function public.delete_vault_secret_on_credential_delete()
returns trigger
language plpgsql
security definer
set search_path = public, vault
as $$
begin
  if old.secret_id is not null then
    delete from vault.secrets where id = old.secret_id;
  end if;
  return old;
end;
$$;

revoke all on function public.delete_vault_secret_on_credential_delete() from public, anon, authenticated;
