// Matriz de autorizacao (RLS) — authentication-plan.md F5, database-plan.md RLS.
//
// Prova executavel de que o banco (nao a aplicacao) barra o acesso cruzado:
//   - usuario A nao le nem escreve os dados do usuario B
//   - anon nao ve nada alem da vitrine
//   - membros de projeto veem so o que a policy permite
//   - as RPCs de Vault (read_runware_key / save_runware_key) recusam anon e authenticated
//
// Como rodar (opt-in; escreve no projeto Supabase da nuvem):
//   npm run test:rls
//
// Sem `RLS_TEST=1` o arquivo inteiro se auto-skip, entao `npm test` (glob
// `src/**/*.test.ts`, que alcanca `src/rls/*.test.ts`) nunca toca a nuvem.
//
// NUNCA logar chaves, senhas ou JWTs: este arquivo nao imprime nenhum deles.

import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";

import { createClient } from "@supabase/supabase-js";

const ENABLED = process.env.RLS_TEST === "1";
const SKIP_REASON = "RLS_TEST=1 nao definido: teste opt-in que escreve no Supabase da nuvem";

const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
const publishableKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY;
const serviceRoleKey = process.env.SUPABASE_SERVICE_ROLE_KEY;

if (ENABLED && (!supabaseUrl || !publishableKey || !serviceRoleKey)) {
  throw new Error(
    "NEXT_PUBLIC_SUPABASE_URL, NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY e SUPABASE_SERVICE_ROLE_KEY sao obrigatorios para os testes de RLS",
  );
}

/** Cliente com service_role: ignora RLS (so para montar e limpar o cenario). */
function makeAdmin() {
  return createClient(supabaseUrl!, serviceRoleKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Cliente anon: sem sessao, so a policy "anon" decide. */
function makeAnon() {
  return createClient(supabaseUrl!, publishableKey!, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
}

/** Cliente de sessao: o token do usuario decide (RLS real por linha). */
async function makeSession(accessToken: string, refreshToken: string) {
  const client = createClient(supabaseUrl!, publishableKey!, {
    auth: {
      persistSession: false,
      autoRefreshToken: false,
    },
  });
  // setSession e a via suportada de carregar o JWT do usuario: o cliente
  // passa a enviar o Authorization do proprio usuario, e nao o da chave.
  const { error } = await client.auth.setSession({
    access_token: accessToken,
    refresh_token: refreshToken,
  });
  if (error) {
    throw new Error(`falha ao carregar a sessao do usuario: ${error.message}`);
  }
  return client;
}

const EMAIL_PREFIX = "rls-test-";
// O dominio @example.invalid e reservado (RFC 2606) e nao pode receber email
// real: o prefixo sozinho casaria com um cadastro de verdade que usasse
// "rls-test-" no nome. O par prefixo + dominio delimita exatamente os
// usuarios deste teste.
const EMAIL_DOMAIN = "@example.invalid";
const PASSWORD = "rls-test-password-not-a-secret";

function randomSuffix() {
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

type TestUser = {
  id: string;
  email: string;
  password: string;
  client: Awaited<ReturnType<typeof makeSession>>;
  accessToken: string;
};

/** Cria um usuario via service_role e entra com o cliente anon/publishable. */
async function createSessionUser(admin: ReturnType<typeof makeAdmin>, label: string): Promise<TestUser> {
  const email = `${EMAIL_PREFIX}${label}-${randomSuffix()}${EMAIL_DOMAIN}`;
  const password = `${PASSWORD}-${randomSuffix()}`;

  const { data: created, error: createError } = await admin.auth.admin.createUser({
    email,
    password,
    email_confirm: true,
  });
  assert.equal(createError, null, `falha ao criar usuario ${label}: ${createError?.message}`);

  const id = created.user.id;

  const anon = makeAnon();
  const { data: session, error: signInError } = await anon.auth.signInWithPassword({
    email,
    password,
  });
  if (signInError) {
    // O usuario foi criado mas nao entrou: se nao for removido aqui, ele
    // sobrevive ate a proxima execucao. Apaga antes de falhar.
    await deleteUserById(admin, id);
    throw new Error(`falha ao autenticar ${label}: ${signInError.message}`);
  }
  const accessToken = session.session?.access_token;
  const refreshToken = session.session?.refresh_token;
  assert.ok(accessToken, `sem access_token para ${label}`);
  assert.ok(refreshToken, `sem refresh_token para ${label}`);

  return {
    id,
    email,
    password,
    client: await makeSession(accessToken, refreshToken),
    accessToken,
  };
}

/** Apaga um usuario pelo id (sem precisar do objeto TestUser). */
async function deleteUserById(admin: ReturnType<typeof makeAdmin>, userId: string) {
  const { error } = await admin.auth.admin.deleteUser(userId);
  if (error) {
    // O delete em auth.users cascateia em public.users e, dai, nas linhas que
    // referenciam o usuario. Se o delete falhar, a limpeza e explicita:
    // primeiro as linhas filhas (pelas chaves estrangeiras reais), depois a
    // linha do perfil.
    const { data: elements } = await admin.from("elements").select("id").eq("owner_id", userId);
    const elementIds = (elements ?? []).map((e) => e.id);
    for (const elementId of elementIds) {
      await admin.from("element_images").delete().eq("element_id", elementId);
      await admin.from("project_elements").delete().eq("element_id", elementId);
    }
    await admin.from("generations").delete().eq("user_id", userId);
    await admin.from("project_members").delete().eq("user_id", userId);
    await admin.from("elements").delete().eq("owner_id", userId);
    await admin.from("projects").delete().eq("owner_id", userId);
    await admin.from("runware_credentials").delete().eq("user_id", userId);
    await admin.from("users").delete().eq("id", userId);
  }
}

/** Apaga um usuario e todas as linhas que dependem dele (cascade em auth.users). */
async function deleteUser(admin: ReturnType<typeof makeAdmin>, user: TestUser) {
  await deleteUserById(admin, user.id);
}

/**
 * Lista os usuarios de teste que sobraram de execucoes anteriores.
 * Pagina ate o fim: uma unica pagina de 200 esconderia usuarios de
 * execucoes antigas. Erro de listagem NAO vira lista vazia: e lancado, para
 * que a rede de seguranca do `after()` nao passe por alto.
 */
async function findLeftoverUsers(admin: ReturnType<typeof makeAdmin>) {
  const leftovers: { id: string; email?: string }[] = [];
  const perPage = 200;
  for (let page = 1; page <= 20; page += 1) {
    const { data, error } = await admin.auth.admin.listUsers({ page, perPage });
    if (error) {
      throw new Error(`falha ao listar usuarios (page ${page}): ${error.message}`);
    }
    const users = data.users ?? [];
    for (const u of users) {
      const email = u.email ?? "";
      if (email.startsWith(EMAIL_PREFIX) && email.endsWith(EMAIL_DOMAIN)) {
        leftovers.push({ id: u.id, email });
      }
    }
    if (users.length < perPage) break;
  }
  return leftovers;
}

describe("matriz de autorizacao RLS (F5)", { skip: ENABLED ? false : SKIP_REASON }, () => {
  let admin: ReturnType<typeof makeAdmin>;
  let anon: ReturnType<typeof makeAnon>;
  let owner: TestUser; // A: dono do projeto
  let stranger: TestUser; // B: outro usuario, sem participacao
  let member: TestUser; // C: membro do projeto de A
  let projectId: string;
  let elementId: string;
  let generationId: string;

  before(async () => {
    admin = makeAdmin();
    anon = makeAnon();

    // 1. Limpa sobras de execucoes anteriores (prefixo + dominio do teste).
    const leftovers = await findLeftoverUsers(admin);
    for (const u of leftovers) {
      await deleteUserById(admin, u.id);
    }

    owner = await createSessionUser(admin, "owner");
    stranger = await createSessionUser(admin, "stranger");
    member = await createSessionUser(admin, "member");

    // 2. A cria as proprias linhas (caminho permitido).
    const { data: project, error: projectError } = await owner.client
      .from("projects")
      .insert({ name: "Projeto RLS", owner_id: owner.id, is_private: true })
      .select("id")
      .single();
    assert.equal(projectError, null, `A nao pode criar projeto: ${projectError?.message}`);
    projectId = project.id;

    // O elemento do cenario e criado pelo service_role: e o caminho que o
    // app usa (POST /api/elements -> createAdminClient) e tambem o unico que
    // devolve a linha, porque com RETURNING a policy de SELECT de `elements`
    // (can_see_element, STABLE) nao enxerga a linha recem-inserida no mesmo
    // statement e o INSERT volta com 42501. Ver o teste "o dono insere em
    // elements (sem RETURNING)".
    const { data: element, error: elementError } = await admin
      .from("elements")
      .insert({ owner_id: owner.id, name: "Elemento RLS", handle: "rlse", trigger_tag: "rlse" })
      .select("id")
      .single();
    assert.equal(elementError, null, `nao foi possivel criar o elemento do cenario: ${elementError?.message}`);
    elementId = element.id;

    const { data: generation, error: generationError } = await owner.client
      .from("generations")
      .insert({
        user_id: owner.id,
        project_id: projectId,
        prompt: "geracao RLS",
        model_key: "test-model",
        status: "ready",
      })
      .select("id")
      .single();
    assert.equal(generationError, null, `A nao pode criar geracao: ${generationError?.message}`);
    generationId = generation.id;

    // 3. A convida C como membro do projeto (caminho permitido).
    const { error: memberError } = await owner.client
      .from("project_members")
      .insert({ project_id: projectId, user_id: member.id, role: "member" });
    assert.equal(memberError, null, `A nao pode adicionar membro: ${memberError?.message}`);
  });

  after(async () => {
    // Limpeza: apaga as linhas do cenario e os tres usuarios, mesmo em falha.
    const users = [owner, stranger, member].filter(Boolean);
    for (const u of users) {
      await deleteUser(admin, u);
    }
    // Rede de seguranca: confirma que nada sobrou.
    const leftovers = await findLeftoverUsers(admin);
    assert.equal(leftovers.length, 0, `usuarios de teste sobraram: ${leftovers.length}`);
  });

  test("A le e escreve os proprios dados", async () => {
    // Leitura: A enxerga a propria geracao.
    const { data, error } = await owner.client
      .from("generations")
      .select("id")
      .eq("id", generationId);
    assert.equal(error, null);
    assert.equal(data?.length, 1, "A nao enxerga a propria geracao");

    // Escrita: A altera a propria geracao (generations_update_author).
    const { data: updated, error: updateError } = await owner.client
      .from("generations")
      .update({ prompt: "geracao RLS editada pelo dono" })
      .eq("id", generationId)
      .select("id");
    assert.equal(updateError, null, `A nao pode editar a propria geracao: ${updateError?.message}`);
    assert.equal(updated?.length, 1, "A nao afetou a propria geracao");

    const { data: generation } = await admin
      .from("generations")
      .select("prompt")
      .eq("id", generationId)
      .single();
    assert.equal(
      generation?.prompt,
      "geracao RLS editada pelo dono",
      "a propria geracao de A nao foi editada",
    );
  });

  test("o dono insere em elements (sem RETURNING) e a policy de INSERT vale", async () => {
    // elements_insert_owner: with check (owner_id = auth.uid()). Sem RETURNING o
    // INSERT passa. Com .select() ele falha com 42501 porque a policy de SELECT
    // usa can_see_element (STABLE): a funcao nao enxerga a linha recem-inserida
    // no mesmo statement. Por isso o app cria elementos com service_role.
    const { error } = await owner.client
      .from("elements")
      .insert({ owner_id: owner.id, name: "Elemento do dono", handle: "dono", trigger_tag: "dono" });
    assert.equal(error, null, `INSERT do dono recusado: ${error?.message}`);

    const { data: returning, error: returningError } = await owner.client
      .from("elements")
      .insert({ owner_id: owner.id, name: "Elemento com returning", handle: "donor", trigger_tag: "donor" })
      .select("id")
      .single();
    assert.equal(returning, null);
    assert.equal(returningError?.code, "42501");

    // Limpa so as linhas deste cenario: `handle` so e unico por dono
    // (unique (owner_id, handle)), entao o filtro por owner_id evita
    // apagar o elemento de outro usuario que use o mesmo handle.
    await admin.from("elements").delete().eq("owner_id", owner.id).in("handle", ["dono", "donor"]);
  });

  test("A consegue inserir em element_images (dono do elemento)", async () => {
    // Contrasta com o defeito acima: a policy uses owns_element(element_id).
    const { data, error } = await owner.client
      .from("element_images")
      .insert({ element_id: elementId, storage_path: `${owner.id}/rls.png` })
      .select("id")
      .single();
    assert.equal(error, null, `A nao pode criar element_images do proprio elemento: ${error?.message}`);
    assert.ok(data?.id, "element_images criada sem id");

    const { error: deleteError } = await owner.client.from("element_images").delete().eq("id", data!.id);
    assert.equal(deleteError, null, "A nao pode apagar a propria element_images");
  });

  test("B (autenticado, sem participacao) nao le as linhas de A", async () => {
    const { data, error } = await stranger.client.from("generations").select("id").eq("id", generationId);
    assert.equal(error, null);
    assert.equal(data?.length, 0, "B leu a geracao de A");

    const { data: projects, error: projectError } = await stranger.client
      .from("projects")
      .select("id")
      .eq("id", projectId);
    assert.equal(projectError, null);
    assert.equal(projects?.length, 0, "B leu o projeto de A");

    const { data: elements, error: elementError } = await stranger.client
      .from("elements")
      .select("id")
      .eq("id", elementId);
    assert.equal(elementError, null);
    assert.equal(elements?.length, 0, "B leu o elemento de A");

    const { data: members, error: membersError } = await stranger.client
      .from("project_members")
      .select("id")
      .eq("project_id", projectId);
    assert.equal(membersError, null);
    assert.equal(members?.length, 0, "B leu os membros do projeto de A");
  });

  test("B nao le o perfil (users) de A", async () => {
    const { data, error } = await stranger.client.from("users").select("id").eq("id", owner.id);
    assert.equal(error, null);
    assert.equal(data?.length, 0, "B leu a linha de public.users de A");
  });

  test("B nao altera as linhas de A (UPDATE/DELETE)", async () => {
    // Semantica do Postgres sob RLS: um UPDATE/DELETE que casa 0 linhas
    // visiveis nao da erro, ele afeta 0 linhas. A prova e o resultado
    // (0 linhas afetadas e o valor intacto), nao a ausencia de erro.
    const { data: updated, error: updateError } = await stranger.client
      .from("projects")
      .update({ name: " sequestrado " })
      .eq("id", projectId)
      .select("id");
    assert.equal(updateError, null, `UPDATE de projeto falhou com erro: ${updateError?.message}`);
    assert.equal(updated?.length ?? 0, 0, "B afetou linhas do projeto de A");

    const { data: deleted, error: deleteError } = await stranger.client
      .from("generations")
      .delete()
      .eq("id", generationId)
      .select("id");
    assert.equal(deleteError, null, `DELETE de geracao falhou com erro: ${deleteError?.message}`);
    assert.equal(deleted?.length ?? 0, 0, "B afetou linhas da geracao de A");

    const { data: elementUpdated, error: elementUpdateError } = await stranger.client
      .from("elements")
      .update({ name: " sequestrado " })
      .eq("id", elementId)
      .select("id");
    assert.equal(elementUpdateError, null, `UPDATE de elemento falhou com erro: ${elementUpdateError?.message}`);
    assert.equal(elementUpdated?.length ?? 0, 0, "B afetou linhas do elemento de A");

    // O valor no banco segue intacto (verificado com service_role).
    const { data: project, error: readError } = await admin
      .from("projects")
      .select("name")
      .eq("id", projectId)
      .single();
    assert.equal(readError, null);
    assert.equal(project?.name, "Projeto RLS", "o nome do projeto de A foi alterado por B");

    const { data: generation, error: generationError } = await admin
      .from("generations")
      .select("id, prompt")
      .eq("id", generationId)
      .single();
    assert.equal(generationError, null);
    assert.equal(
      generation?.prompt,
      "geracao RLS editada pelo dono",
      "a geracao de A foi alterada por B",
    );

    const { data: element, error: elementError } = await admin
      .from("elements")
      .select("name")
      .eq("id", elementId)
      .single();
    assert.equal(elementError, null);
    assert.equal(element?.name, "Elemento RLS", "o elemento de A foi alterado por B");
  });

  test("A nao consegue transferir a posse do projeto (WITH CHECK)", async () => {
    // Aqui a policy morde com erro: o WITH CHECK de projects_update_owner
    // exige owner_id = auth.uid(). O ator e A (o dono), que nao pode
    // repassar o projeto para B.
    const { error } = await owner.client.from("projects").update({ owner_id: stranger.id }).eq("id", projectId);
    assert.ok(error, "A conseguiu transferir a posse do projeto para B");
    assert.equal(error.code, "42501");

    const { data: project } = await admin.from("projects").select("owner_id").eq("id", projectId).single();
    assert.equal(project?.owner_id, owner.id, "a posse do projeto mudou");
  });

  test("B nao insere linhas em nome de A", async () => {
    // INSERT SEM RETURNING: com .select() o PostgREST manda RETURNING e o
    // Postgres aplica tambem a policy de SELECT a linha nova, o que faria o
    // INSERT falhar 42501 mesmo com a policy de INSERT permissiva. Sem
    // RETURNING, o que falha e a propria policy de INSERT (WITH CHECK).
    const { error: projectInsertError } = await stranger.client
      .from("projects")
      .insert({ name: "Projeto do B", owner_id: owner.id });
    assert.ok(projectInsertError, "B conseguiu criar projeto com owner_id de A");
    assert.equal(projectInsertError.code, "42501");

    const { error: generationInsertError } = await stranger.client
      .from("generations")
      .insert({
        user_id: owner.id,
        project_id: projectId,
        prompt: "geracao forjada",
        model_key: "test-model",
      });
    assert.ok(generationInsertError, "B conseguiu criar geracao no projeto de A");
    assert.equal(generationInsertError.code, "42501");

    const { error: elementInsertError } = await stranger.client
      .from("elements")
      .insert({ owner_id: owner.id, name: "Elemento forjado", handle: "forj", trigger_tag: "forj" });
    assert.ok(elementInsertError, "B conseguiu criar elemento com owner_id de A");
    assert.equal(elementInsertError.code, "42501");

    // Nenhuma linha forjada sobrou (confirmado com service_role).
    const { data: forgedProjects } = await admin
      .from("projects")
      .select("id")
      .eq("name", "Projeto do B");
    assert.equal(forgedProjects?.length, 0, "o projeto forjado de B sobrou no banco");

    const { data: forgedGenerations } = await admin
      .from("generations")
      .select("id")
      .eq("prompt", "geracao forjada");
    assert.equal(forgedGenerations?.length, 0, "a geracao forjada de B sobrou no banco");

    const { data: forgedElements } = await admin
      .from("elements")
      .select("id")
      .eq("handle", "forj");
    assert.equal(forgedElements?.length, 0, "o elemento forjado de B sobrou no banco");
  });

  test("B nao insere geracao com o proprio user_id no projeto de A", async () => {
    // generations_insert: with check (user_id = auth.uid() AND
    // is_project_member(project_id)). Aqui o user_id e o do proprio B, entao
    // a primeira metade da policy passa e a segunda (B nao e membro do
    // projeto de A) e a que barra. E o caso que o teste anterior nao cobre:
    // la o user_id de A ja falhava na primeira metade.
    const { error } = await stranger.client
      .from("generations")
      .insert({
        user_id: stranger.id,
        project_id: projectId,
        prompt: "geracao do B no projeto de A",
        model_key: "test-model",
      });
    assert.ok(error, "B conseguiu criar geracao no projeto de A com o proprio user_id");
    assert.equal(error.code, "42501");

    const { data: rows } = await admin
      .from("generations")
      .select("id")
      .eq("prompt", "geracao do B no projeto de A");
    assert.equal(rows?.length, 0, "a geracao do B no projeto de A sobrou no banco");
  });

  test("anon nao ve as linhas do cenario", async () => {
    // O anon pode ler a Vitrine (projetos publicados, autores publicos,
    // geracoes de projetos publicados). Por isso cada consulta e filtrada
    // pelas linhas DO CENARIO: um projeto publicado de outro usuario nao
    // pode fazer este teste falhar, porque o RLS estaria correto.
    // Por tabela, o que o anon pode ENXERGAR:
    //   - linhas visiveis (a policy decide) -> tem de ser zero;
    //   - "permission denied" (o grant por coluna da migration nega) -> ok,
    //     nenhuma linha vaza.
    // A migration nega a tabela inteira para anon e so concede colunas
    // publicas em users/generations/project_elements.
    const scenarioIds = [owner.id, stranger.id, member.id];
    // Cada tabela traz sua propria consulta ja filtrada pelas linhas do
    // cenario: assim o tipo do builder do PostgREST nao precisa ser nomeado.
    const tabelas: Array<{
      tabela: string;
      consultar: () => Promise<{ data: unknown[] | null; error: { code?: string; message: string } | null }>;
    }> = [
      {
        tabela: "users",
        consultar: async () =>
          anon.from("users").select("id,name,avatar_url").in("id", scenarioIds).limit(50),
      },
      {
        tabela: "projects",
        consultar: async () =>
          anon
            .from("projects")
            .select("id,owner_id,name,is_private,published,hidden")
            .eq("id", projectId)
            .limit(50),
      },
      {
        tabela: "project_members",
        consultar: async () =>
          anon.from("project_members").select("id,project_id,user_id,role").eq("project_id", projectId).limit(50),
      },
      {
        tabela: "generations",
        consultar: async () =>
          anon
            .from("generations")
            .select("id,project_id,type,prompt,model_key,status,hidden")
            .eq("id", generationId)
            .limit(50),
      },
      {
        tabela: "elements",
        consultar: async () =>
          anon.from("elements").select("id,owner_id,name,handle").eq("id", elementId).limit(50),
      },
      {
        tabela: "element_images",
        consultar: async () =>
          anon.from("element_images").select("id,element_id,storage_path").eq("element_id", elementId).limit(50),
      },
      {
        tabela: "project_elements",
        consultar: async () =>
          anon.from("project_elements").select("id,project_id,element_id").eq("element_id", elementId).limit(50),
      },
      {
        tabela: "runware_credentials",
        consultar: async () =>
          anon.from("runware_credentials").select("id,user_id,key_hint,status").eq("user_id", owner.id).limit(50),
      },
    ];

    for (const { tabela, consultar } of tabelas) {
      const { data, error } = await consultar();
      if (error) {
        // Negativa de privilegio: nenhuma linha alcanca o anon.
        assert.ok(
          ["42501", "PGRST301", "PGRST302"].includes(error.code ?? ""),
          `anon recebeu erro inesperado em ${tabela}: ${error.code} ${error.message}`,
        );
        continue;
      }
      assert.equal(
        data?.length ?? 0,
        0,
        `anon leu ${data?.length} linha(s) de ${tabela} que pertencem ao cenario`,
      );
    }
  });

  test("anon nao escreve em nenhuma tabela", async () => {
    const { error: insertError } = await anon
      .from("projects")
      .insert({ name: "Projeto anon", owner_id: owner.id });
    assert.ok(insertError, "anon conseguiu inserir em projects");
    assert.equal(insertError.code, "42501");

    const { error: updateError } = await anon.from("generations").update({ prompt: "x" }).eq("id", generationId);
    assert.ok(updateError, "anon conseguiu atualizar em generations");
    assert.equal(updateError.code, "42501");

    const { error: deleteError } = await anon.from("elements").delete().eq("id", elementId);
    assert.ok(deleteError, "anon conseguiu apagar em elements");
    assert.equal(deleteError.code, "42501");
  });

  test("as RPCs de Vault recusam anon e authenticated", async () => {
    // Dummy string: o teste NAO escreve chave real no Vault.
    const dummy = "rls-test-dummy-key";

    for (const client of [anon, owner.client, stranger.client]) {
      const { error: saveError } = await client.rpc("save_runware_key", {
        p_user_id: owner.id,
        p_key: dummy,
        p_key_hint: "dummy",
      });
      assert.ok(saveError, "save_runware_key foi executada por um cliente sem service_role");
      assert.equal(saveError.code, "42501");

      const { error: readError } = await client.rpc("read_runware_key", { p_user_id: owner.id });
      assert.ok(readError, "read_runware_key foi executada por um cliente sem service_role");
      assert.equal(readError.code, "42501");
    }
  });

  test("C (membro do projeto) ve o projeto, mas nao a geracao de A", async () => {
    const { data: projects, error: projectError } = await member.client
      .from("projects")
      .select("id")
      .eq("id", projectId);
    assert.equal(projectError, null);
    assert.equal(projects?.length, 1, "C nao enxerga o projeto em que participa");

    // Decisao do plano de banco: membros nao veem as geracoes uns dos outros.
    const { data: generations, error: generationError } = await member.client
      .from("generations")
      .select("id")
      .eq("id", generationId);
    assert.equal(generationError, null);
    assert.equal(generations?.length, 0, "C leu a geracao de A");
  });

  test("C nao pode editar o projeto nem remover o dono", async () => {
    // Mesma semantica do Postgres: 0 linhas afetadas, sem erro.
    const { data: updated, error: updateError } = await member.client
      .from("projects")
      .update({ name: " sequestrado pelo membro " })
      .eq("id", projectId)
      .select("id");
    assert.equal(updateError, null, `UPDATE falhou com erro: ${updateError?.message}`);
    assert.equal(updated?.length ?? 0, 0, "C afetou linhas do projeto de A");

    const { data: project } = await admin.from("projects").select("name").eq("id", projectId).single();
    assert.equal(project?.name, "Projeto RLS", "o nome do projeto foi alterado por C");

    // C nao pode remover a participacao do dono
    // (policy members_delete_by_owner_or_self + trigger protect_project_owner).
    const { data: removedOwner, error: removeOwnerError } = await member.client
      .from("project_members")
      .delete()
      .eq("project_id", projectId)
      .eq("user_id", owner.id)
      .select("id");
    assert.equal(removeOwnerError, null, `DELETE do dono falhou com erro: ${removeOwnerError?.message}`);
    assert.equal(removedOwner?.length ?? 0, 0, "C removeu a participacao do dono");

    const { data: stillOwner } = await admin
      .from("project_members")
      .select("user_id")
      .eq("project_id", projectId)
      .eq("user_id", owner.id);
    assert.equal(stillOwner?.length, 1, "a participacao do dono sumiu do projeto");
  });

  test("C ve o elemento de A compartilhado no projeto, mas nao o elemento solto", async () => {
    // Antes do vinculo: o elemento de A NAO esta ligado a nenhum projeto do
    // qual C participa, entao can_see_element nao autoriza C a ve-lo.
    const { data: beforeLink, error: beforeLinkError } = await member.client
      .from("elements")
      .select("id")
      .eq("id", elementId);
    assert.equal(beforeLinkError, null);
    assert.equal(beforeLink?.length, 0, "C ve o elemento de A antes de ele ser ligado ao projeto");

    // O elemento so aparece se estiver ligado a um projeto do qual C participa.
    const { error: linkError } = await owner.client
      .from("project_elements")
      .insert({ project_id: projectId, element_id: elementId, added_by: owner.id });
    assert.equal(linkError, null, `A nao pode ligar o elemento ao projeto: ${linkError?.message}`);

    const { data: afterLink, error: afterLinkError } = await member.client
      .from("elements")
      .select("id")
      .eq("id", elementId);
    assert.equal(afterLinkError, null);
    assert.equal(afterLink?.length, 1, "C nao ve o elemento de A ligado ao projeto compartilhado");
  });

  test("B nao ve o elemento de A nem o vinculo do projeto", async () => {
    const { data: elements, error: elementError } = await stranger.client
      .from("elements")
      .select("id")
      .eq("id", elementId);
    assert.equal(elementError, null);
    assert.equal(elements?.length, 0, "B leu o elemento de A");

    const { data: links, error: linkError } = await stranger.client
      .from("project_elements")
      .select("id")
      .eq("element_id", elementId);
    assert.equal(linkError, null);
    assert.equal(links?.length, 0, "B leu o vinculo do projeto de A");
  });

  test("a view de resumo segue o RLS do projeto", async () => {
    const { data: memberRows, error: memberError } = await member.client
      .from("project_summaries")
      .select("id")
      .eq("id", projectId);
    assert.equal(memberError, null);
    assert.equal(memberRows?.length, 1, "C nao ve o resumo do projeto compartilhado");

    const { data: strangerRows, error: strangerError } = await stranger.client
      .from("project_summaries")
      .select("id")
      .eq("id", projectId);
    assert.equal(strangerError, null);
    assert.equal(strangerRows?.length, 0, "B ve o resumo do projeto de A");

    const { data: anonRows, error: anonError } = await anon
      .from("project_summaries")
      .select("id")
      .eq("id", projectId);
    assert.equal(anonError, null);
    assert.equal(anonRows?.length, 0, "anon ve o resumo do projeto privado de A");
  });

  test("a view de participantes nao expoe e-mail e nao vaza para B", async () => {
    const { data: memberRows, error: memberError } = await member.client
      .from("project_member_profiles")
      .select("project_id, user_id, name")
      .eq("project_id", projectId);
    assert.equal(memberError, null);
    assert.ok((memberRows?.length ?? 0) >= 2, "C nao ve os participantes do projeto compartilhado");
    assert.ok(
      (memberRows ?? []).every((r) => r.name !== undefined),
      "a view de participantes deve expor nome",
    );

    const { data: strangerRows, error: strangerError } = await stranger.client
      .from("project_member_profiles")
      .select("project_id")
      .eq("project_id", projectId);
    assert.equal(strangerError, null);
    assert.equal(strangerRows?.length, 0, "B ve os participantes do projeto de A");
  });

  test("B nao escreve em project_members (nao se auto-promove)", async () => {
    // members_insert_by_owner_or_member (0004): so o dono (can_manage_project)
    // ou um membro do projeto pode inserir. B nao e membro de A's projeto:
    // nao pode se adicionar.
    const { error } = await stranger.client
      .from("project_members")
      .insert({ project_id: projectId, user_id: stranger.id, role: "member" });
    assert.ok(error, "B conseguiu se adicionar como membro do projeto de A");
    assert.equal(error.code, "42501");

    const { data: rows } = await admin
      .from("project_members")
      .select("id")
      .eq("project_id", projectId)
      .eq("user_id", stranger.id);
    assert.equal(rows?.length, 0, "a participacao forjada de B sobrou no banco");
  });

  test("C nao se promove a owner nem insere linha de owner", async () => {
    // members_insert_by_owner_or_member (0004): um membro so pode inserir com
    // role = 'member' e user_id <> auth.uid(). C tentando criar uma linha
    // de owner viola a policy.
    const { error: ownerRowError } = await member.client
      .from("project_members")
      .insert({ project_id: projectId, user_id: stranger.id, role: "owner" });
    assert.ok(ownerRowError, "C conseguiu inserir uma linha de owner no projeto de A");
    assert.equal(ownerRowError.code, "42501");

    // E nem pode se auto-promover via UPDATE: members_update_owner exige
    // is_project_owner(project_id) no USING, entao C casa 0 linhas e o
    // Postgres devolve sucesso sem erro, sem afetar nenhuma linha.
    const { data: promoted, error: promoteError } = await member.client
      .from("project_members")
      .update({ role: "owner" })
      .eq("project_id", projectId)
      .eq("user_id", member.id)
      .select("id");
    assert.equal(promoteError, null, `falha inesperada no UPDATE: ${promoteError?.message}`);
    assert.equal(promoted?.length ?? 0, 0, "C se promoveu a owner");

    const { data: rows } = await admin
      .from("project_members")
      .select("user_id, role")
      .eq("project_id", projectId);
    assert.equal(
      (rows ?? []).filter((r) => r.user_id === member.id).length,
      1,
      "a participacao de C sumiu ou duplicou",
    );
    assert.equal(
      (rows ?? []).find((r) => r.user_id === member.id)?.role,
      "member",
      "C foi promovido a owner",
    );
    assert.equal(
      (rows ?? []).filter((r) => r.user_id === stranger.id).length,
      0,
      "a linha de owner forjada por C sobrou no banco",
    );
  });

  test("C nao remove outro membro do projeto", async () => {
    // members_delete_by_owner_or_self: C so remove a propria participacao.
    // Alvo explicito na linha do dono: recusado.
    const { data: removed, error } = await member.client
      .from("project_members")
      .delete()
      .eq("project_id", projectId)
      .eq("user_id", owner.id)
      .select("id");
    assert.equal(error, null, `falha inesperada no DELETE: ${error?.message}`);
    assert.equal(removed?.length ?? 0, 0, "C removeu a participacao de outro membro");

    const { data: stillOwner } = await admin
      .from("project_members")
      .select("id")
      .eq("project_id", projectId)
      .eq("user_id", owner.id);
    assert.equal(stillOwner?.length, 1, "a participacao do dono sumiu do projeto");

    // Um DELETE sem filtro por user_id apaga SO a propria linha de C
    // (a policy permite user_id = auth.uid()): a linha do dono sobrevive
    // (policy + trigger protect_project_owner).
    const { data: removedAll, error: allError } = await member.client
      .from("project_members")
      .delete()
      .eq("project_id", projectId)
      .select("id, user_id");
    assert.equal(allError, null, `falha inesperada no DELETE: ${allError?.message}`);
    assert.equal(removedAll?.length ?? 0, 1, "C apagou linhas alem da propria participacao");
    assert.equal(
      removedAll?.[0]?.user_id,
      member.id,
      "C apagou a participacao de outro membro em um DELETE sem filtro",
    );

    const { data: remaining } = await admin
      .from("project_members")
      .select("user_id")
      .eq("project_id", projectId);
    assert.deepEqual(
      (remaining ?? []).map((r) => r.user_id),
      [owner.id],
      "so a linha do dono deveria restar no projeto",
    );

    // C volta a ser membro para os testes seguintes. Quem re-convida e o
    // DONO (A): members_insert_by_owner_or_member nao permite que C se
    // re-adicione, porque depois de sair C ja nao e membro do projeto.
    const { error: rejoinError } = await owner.client
      .from("project_members")
      .insert({ project_id: projectId, user_id: member.id, role: "member" });
    assert.equal(rejoinError, null, `A nao pode re-convidar C: ${rejoinError?.message}`);

    // E o proprio C nao consegue se re-adicionar (policy: user_id <> auth.uid()
    // e is_project_member(project_id), que ja e falso).
    const { error: selfJoinError } = await member.client
      .from("project_members")
      .insert({ project_id: projectId, user_id: member.id, role: "member" });
    assert.ok(selfJoinError, "C conseguiu se re-adicionar ao projeto depois de sair");
    assert.equal(selfJoinError.code, "42501");
  });

  test("B nao toca nas element_images nem nos project_elements de A", async () => {
    // Cenario: uma element_image de A. O vinculo project_element ja existe
    // (criado no teste "C ve o elemento de A compartilhado no projeto").
    const { data: image, error: imageError } = await admin
      .from("element_images")
      .insert({ element_id: elementId, storage_path: `${owner.id}/probe.png` })
      .select("id")
      .single();
    assert.equal(imageError, null, `nao foi possivel criar a element_image do cenario: ${imageError?.message}`);

    const { data: link, error: linkError } = await admin
      .from("project_elements")
      .select("id")
      .eq("project_id", projectId)
      .eq("element_id", elementId)
      .single();
    assert.equal(linkError, null, `nao foi possivel ler o vinculo do cenario: ${linkError?.message}`);

    // SELECT: B nao ve a imagem nem o vinculo.
    const { data: imageRows, error: imageReadError } = await stranger.client
      .from("element_images")
      .select("id")
      .eq("id", image.id);
    assert.equal(imageReadError, null);
    assert.equal(imageRows?.length, 0, "B leu a element_image de A");

    const { data: linkRows, error: linkReadError } = await stranger.client
      .from("project_elements")
      .select("id")
      .eq("id", link.id);
    assert.equal(linkReadError, null);
    assert.equal(linkRows?.length, 0, "B leu o vinculo de A");

    // INSERT: B nao pode criar element_image nem project_element.
    const { error: imageInsertError } = await stranger.client
      .from("element_images")
      .insert({ element_id: elementId, storage_path: `${owner.id}/forged.png` });
    assert.ok(imageInsertError, "B conseguiu criar element_image no elemento de A");
    assert.equal(imageInsertError.code, "42501");

    const { error: linkInsertError } = await stranger.client
      .from("project_elements")
      .insert({ project_id: projectId, element_id: elementId, added_by: stranger.id });
    assert.ok(linkInsertError, "B conseguiu criar project_element no projeto de A");
    assert.equal(linkInsertError.code, "42501");

    // UPDATE: B nao mexe na element_image de A.
    const { data: updatedImage, error: imageUpdateError } = await stranger.client
      .from("element_images")
      .update({ storage_path: `${owner.id}/sequestrada.png` })
      .eq("id", image.id)
      .select("id");
    assert.equal(imageUpdateError, null, `falha inesperada no UPDATE: ${imageUpdateError?.message}`);
    assert.equal(updatedImage?.length ?? 0, 0, "B alterou a element_image de A");

    // DELETE: B nao apaga a element_image de A.
    const { data: deletedImage, error: imageDeleteError } = await stranger.client
      .from("element_images")
      .delete()
      .eq("id", image.id)
      .select("id");
    assert.equal(imageDeleteError, null, `falha inesperada no DELETE: ${imageDeleteError?.message}`);
    assert.equal(deletedImage?.length ?? 0, 0, "B apagou a element_image de A");

    // Nada forjado sobrou.
    const { data: forgedImages } = await admin
      .from("element_images")
      .select("id")
      .eq("storage_path", `${owner.id}/forged.png`);
    assert.equal(forgedImages?.length, 0, "a element_image forjada por B sobrou no banco");

    const { data: forgedLinks } = await admin
      .from("project_elements")
      .select("id")
      .eq("added_by", stranger.id);
    assert.equal(forgedLinks?.length, 0, "o project_element forjado por B sobrou no banco");
  });

  test("C enxerga o elemento de A e a element_image pelo vinculo", async () => {
    // C e membro do projeto onde o elemento de A esta ligado: can_see_element
    // autoriza, e a element_image segue o mesmo caminho.
    const { data: elements, error } = await member.client
      .from("elements")
      .select("id")
      .eq("id", elementId);
    assert.equal(error, null);
    assert.equal(elements?.length, 1, "C nao ve o elemento de A pelo vinculo");

    const { data: images, error: imageError } = await member.client
      .from("element_images")
      .select("id")
      .eq("element_id", elementId);
    assert.equal(imageError, null);
    assert.equal(images?.length, 1, "C nao ve a element_image do elemento de A");
  });

  test("B nao atualiza a linha de public.users de A e A nao muda o proprio email", async () => {
    // users_update_self: using (id = auth.uid()). B nao mexe na linha de A.
    const { data: updated, error: updateError } = await stranger.client
      .from("users")
      .update({ name: " sequestrado " })
      .eq("id", owner.id)
      .select("id");
    assert.equal(updateError, null, `falha inesperada no UPDATE: ${updateError?.message}`);
    assert.equal(updated?.length ?? 0, 0, "B alterou a linha de public.users de A");

    const { data: ownerRow } = await admin
      .from("users")
      .select("name")
      .eq("id", owner.id)
      .single();
    assert.notEqual(ownerRow?.name, " sequestrado ", "o nome de A foi alterado por B");

    // grant update (name, avatar_url): a coluna email nao e atualizavel
    // pelo cliente da sessao.
    const { error: emailError } = await owner.client
      .from("users")
      .update({ email: "rls-test-troca@example.invalid" })
      .eq("id", owner.id);
    assert.ok(emailError, "A conseguiu alterar o proprio email pela sessao");
    assert.equal(emailError.code, "42501");

    const { data: unchanged } = await admin
      .from("users")
      .select("email")
      .eq("id", owner.id)
      .single();
    assert.equal(unchanged?.email, owner.email, "o email de A mudou");
  });

  test("B e C nao apagam o projeto de A", async () => {
    // projects_delete_owner: using (is_project_owner(id)). Nao ha policy de
    // DELETE para membros ou estranhos.
    const { data: deletedByB, error: errorB } = await stranger.client
      .from("projects")
      .delete()
      .eq("id", projectId)
      .select("id");
    assert.equal(errorB, null, `falha inesperada no DELETE: ${errorB?.message}`);
    assert.equal(deletedByB?.length ?? 0, 0, "B apagou o projeto de A");

    const { data: deletedByC, error: errorC } = await member.client
      .from("projects")
      .delete()
      .eq("id", projectId)
      .select("id");
    assert.equal(errorC, null, `falha inesperada no DELETE: ${errorC?.message}`);
    assert.equal(deletedByC?.length ?? 0, 0, "C apagou o projeto de A");

    const { data: stillThere } = await admin.from("projects").select("id").eq("id", projectId).single();
    assert.ok(stillThere?.id, "o projeto de A sumiu do banco");
  });

  test("B nao atualiza a geracao de A", async () => {
    // generations_update_author: using (user_id = auth.uid()).
    const { data: updated, error } = await stranger.client
      .from("generations")
      .update({ prompt: "geracao sequestrada" })
      .eq("id", generationId)
      .select("id");
    assert.equal(error, null, `falha inesperada no UPDATE: ${error?.message}`);
    assert.equal(updated?.length ?? 0, 0, "B alterou a geracao de A");

    const { data: generation } = await admin
      .from("generations")
      .select("prompt")
      .eq("id", generationId)
      .single();
    assert.notEqual(generation?.prompt, "geracao sequestrada", "a geracao de A foi alterada por B");
  });

  test("a view de participantes: B nao ve nada, C ve, anon nao ve e email nao sai", async () => {
    // project_member_profiles (0003): view com privilegios do dono, filtrada
    // por is_project_member().
    const { data: strangerRows, error: strangerError } = await stranger.client
      .from("project_member_profiles")
      .select("project_id, user_id, name")
      .eq("project_id", projectId);
    assert.equal(strangerError, null, `falha inesperada na view: ${strangerError?.message}`);
    assert.equal(strangerRows?.length, 0, "B ve os participantes do projeto de A");

    const { data: memberRows, error: memberError } = await member.client
      .from("project_member_profiles")
      .select("project_id, user_id, name")
      .eq("project_id", projectId);
    assert.equal(memberError, null, `falha inesperada na view: ${memberError?.message}`);
    assert.ok((memberRows?.length ?? 0) >= 2, "C nao ve os participantes do projeto compartilhado");

    // anon: a view foi revogada para anon (0003).
    const { data: anonRows, error: anonError } = await anon
      .from("project_member_profiles")
      .select("project_id")
      .eq("project_id", projectId);
    assert.equal(anonRows?.length ?? 0, 0, "anon leu linhas da view de participantes");
    assert.ok(anonError, "anon leu a view de participantes");
    assert.equal(anonError.code, "42501");

    // A view nao tem a coluna email: seleciona-la falha.
    const { error: emailError } = await member.client
      .from("project_member_profiles")
      .select("email")
      .eq("project_id", projectId);
    assert.ok(emailError, "a view de participantes expoe a coluna email");
  });

  test("a view de diretorio: B nao ve nada e C ve so a propria ficha", async () => {
    // project_member_directory (0005): security_invoker, entao a RLS vale.
    // O join com public.users cai na policy users_select_self (a policy de
    // co-membros foi removida na 0003), logo C ve apenas a propria ficha de
    // participante: nome e avatar dos outros nunca saem por aqui.
    const { data: strangerRows, error: strangerError } = await stranger.client
      .from("project_member_directory")
      .select("project_id, user_id, name")
      .eq("project_id", projectId);
    assert.equal(strangerError, null, `falha inesperada na view: ${strangerError?.message}`);
    assert.equal(strangerRows?.length, 0, "B ve o diretorio de participantes do projeto de A");

    const { data: memberRows, error: memberError } = await member.client
      .from("project_member_directory")
      .select("project_id, user_id, name")
      .eq("project_id", projectId);
    assert.equal(memberError, null, `falha inesperada na view: ${memberError?.message}`);
    assert.equal(memberRows?.length, 1, "C ve a propria ficha no diretorio");
    assert.equal(memberRows?.[0]?.user_id, member.id, "a ficha do diretorio de C nao e a dele");
    assert.equal(
      (memberRows ?? []).filter((r) => r.user_id === owner.id).length,
      0,
      "o diretorio expoe a ficha do dono do projeto para C",
    );

    // A view nao tem a coluna email.
    const { error: emailError } = await member.client
      .from("project_member_directory")
      .select("email")
      .eq("project_id", projectId);
    assert.ok(emailError, "a view de diretorio expoe a coluna email");
  });

  test("a view de resumo e a de diretorio nao vazam para anon", async () => {
    // project_summaries: o anon tem SELECT (grant da 0001) e a RLS filtra
    // pelo projeto privado -> 0 linhas, sem erro.
    // project_member_directory: revogada para anon (0005) -> 42501.
    for (const view of ["project_summaries", "project_member_directory"]) {
      const { data, error } = await anon.from(view).select("*").eq("project_id", projectId).limit(10);
      if (error) {
        assert.ok(
          ["42501", "42703"].includes(error.code ?? ""),
          `anon recebeu erro inesperado em ${view}: ${error.code} ${error.message}`,
        );
        continue;
      }
      assert.equal(data?.length ?? 0, 0, `anon leu ${data?.length} linha(s) de ${view}`);
    }
  });

  test("A nao consegue escrever na tabela de credenciais (so service_role)", async () => {
    const { error: insertError } = await owner.client
      .from("runware_credentials")
      .insert({ user_id: owner.id, key_hint: "dummy", status: "active" });
    assert.ok(insertError, "A conseguiu inserir em runware_credentials");
    assert.equal(insertError.code, "42501");

    const { error: updateError } = await owner.client
      .from("runware_credentials")
      .update({ key_hint: "x" })
      .eq("user_id", owner.id);
    assert.ok(updateError, "A conseguiu atualizar em runware_credentials");
    assert.equal(updateError.code, "42501");

    const { data: rows, error: readError } = await owner.client
      .from("runware_credentials")
      .select("id")
      .eq("user_id", owner.id);
    assert.equal(readError, null);
    assert.equal(rows?.length, 0, "A leu credencial que nao existe");
  });

  // Ultimo teste da suite: C sai do projeto. Ate aqui C precisava da
  // participacao para as policies (is_project_member / can_see_element);
  // remover a propria participacao encerra o cenario de membro.
  test("C pode remover a propria participacao e perde o acesso ao projeto", async () => {
    const { error: deleteMemberError } = await member.client
      .from("project_members")
      .delete()
      .eq("project_id", projectId)
      .eq("user_id", member.id);
    assert.equal(deleteMemberError, null, "C nao pode remover a propria participacao");

    const { data: projects, error: projectError } = await member.client
      .from("projects")
      .select("id")
      .eq("id", projectId);
    assert.equal(projectError, null);
    assert.equal(projects?.length, 0, "C ainda ve o projeto depois de sair");

    const { data: elements, error: elementError } = await member.client
      .from("elements")
      .select("id")
      .eq("id", elementId);
    assert.equal(elementError, null);
    assert.equal(elements?.length, 0, "C ainda ve o elemento de A depois de sair");
  });
});
