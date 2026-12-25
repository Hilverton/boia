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
    // Skills: primeiro os filhos (skill_materials), depois a skill do dono.
    const { data: skills } = await admin.from("skills").select("id").eq("owner_id", userId);
    for (const skill of skills ?? []) {
      await admin.from("skill_materials").delete().eq("skill_id", skill.id);
    }
    await admin.from("skills").delete().eq("owner_id", userId);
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
  let skillId: string;
  let skillMaterialId: string;
  let skillObjectPath: string;
  let strangerSkillId: string;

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

    // 2. O cenario cria as proprias linhas pelo caminho do app: service_role.
    // Desde a 0014 o cliente de sessao nao insere em projects, project_members,
    // elements nem skills (ver o teste "o dono nao insere em elements pelo cliente").
    const { data: project, error: projectError } = await admin
      .from("projects")
      .insert({ name: "Projeto RLS", owner_id: owner.id, is_private: true })
      .select("id")
      .single();
    assert.equal(projectError, null, `nao foi possivel criar o projeto do cenario: ${projectError?.message}`);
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

    // Skill de A. Sem policy de INSERT para authenticated (0014): a skill e
    // criada com service_role, como o app faz. O material tambem.
    const { data: skill, error: skillError } = await admin
      .from("skills")
      .insert({
        owner_id: owner.id,
        name: "Skill RLS",
        summary: "Resumo da skill de teste",
        output_type: "image",
      })
      .select("id")
      .single();
    assert.equal(skillError, null, `A nao pode criar skill: ${skillError?.message}`);
    skillId = skill.id;

    const { data: material, error: materialError } = await admin
      .from("skill_materials")
      .insert({
        skill_id: skillId,
        label: "Image1",
        storage_path: `${owner.id}/${skillId}/material.png`,
      })
      .select("id")
      .single();
    assert.equal(materialError, null, `nao foi possivel criar o material do cenario: ${materialError?.message}`);
    skillMaterialId = material.id;

    // Objeto no bucket privado skills, sob a pasta de A (<uid>/<skillId>/...).
    skillObjectPath = `${owner.id}/${skillId}/probe.png`;
    const { error: uploadError } = await admin.storage
      .from("skills")
      .upload(skillObjectPath, Buffer.from("rls-probe"), {
        contentType: "image/png",
        upsert: true,
      });
    assert.equal(uploadError, null, `nao foi possivel criar o objeto do cenario no bucket skills: ${uploadError?.message}`);

    // Skill de B, criada com service_role (sem INSERT pelo cliente desde a
    // 0014). Necessaria para testar "mover material para a skill de B" e o
    // trigger de caminho com uma skill alheia visivel a B.
    const { data: strangerSkill, error: strangerSkillError } = await admin
      .from("skills")
      .insert({ owner_id: stranger.id, name: "Skill do B", summary: "Resumo da skill de B" })
      .select("id")
      .single();
    assert.equal(strangerSkillError, null, `B nao pode criar a propria skill: ${strangerSkillError?.message}`);
    strangerSkillId = strangerSkill.id;

    // 3. A convida C como membro do projeto (caminho do app: service_role).
    const { error: memberError } = await admin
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
    // O objeto do bucket nao cascateia com o usuario: remove explicitamente.
    if (skillObjectPath) {
      await admin.storage.from("skills").remove([skillObjectPath]);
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

  test("o dono nao insere em elements pelo cliente (0014: sem policy de INSERT)", async () => {
    // Antes a policy elements_insert_owner deixava o dono inserir direto,
    // contornando o limite de 15 elementos do Essencial. A 0014 removeu essa
    // policy: o INSERT pelo cliente de sessao falha com 42501, com ou sem
    // RETURNING. O app cria elementos com service_role (POST /api/elements).
    const { error } = await owner.client
      .from("elements")
      .insert({ owner_id: owner.id, name: "Elemento do dono", handle: "dono", trigger_tag: "dono" });
    assert.ok(error, "o dono inseriu em elements pelo cliente");
    assert.equal(error.code, "42501");

    const { data: returning, error: returningError } = await owner.client
      .from("elements")
      .insert({ owner_id: owner.id, name: "Elemento com returning", handle: "donor", trigger_tag: "donor" })
      .select("id")
      .single();
    assert.equal(returning, null);
    assert.equal(returningError?.code, "42501");

    // Nenhuma linha foi criada (confirmado com service_role). `handle` so e
    // unico por dono (unique (owner_id, handle)): o filtro por owner_id nao
    // toca o elemento de outro usuario.
    const { data: rows } = await admin
      .from("elements")
      .select("id")
      .eq("owner_id", owner.id)
      .in("handle", ["dono", "donor"]);
    assert.equal(rows?.length ?? 0, 0, "um INSERT recusado deixou linha no banco");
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

  test("A nao consegue transferir a posse do projeto (0014: sem policy de UPDATE)", async () => {
    // Antes, projects_update_owner (WITH CHECK owner_id = auth.uid()) recusava
    // a transferencia com 42501. A 0014 removeu essa policy: sem policy de
    // UPDATE, o cliente de sessao casa 0 linhas e nao recebe erro. Renomear e
    // transferir projeto passam pelo servidor (service_role).
    const { data: updated, error } = await owner.client
      .from("projects")
      .update({ owner_id: stranger.id })
      .eq("id", projectId)
      .select("id");
    assert.equal(error, null, `UPDATE falhou com erro: ${error?.message}`);
    assert.equal(updated?.length ?? 0, 0, "A afetou o projeto pelo cliente");

    const { data: project } = await admin.from("projects").select("owner_id").eq("id", projectId).single();
    assert.equal(project?.owner_id, owner.id, "a posse do projeto mudou");
  });

  test("B nao insere linhas em nome de A", async () => {
    // Sem policy de INSERT para authenticated em projects, elements e
    // project_members (0014), o INSERT de B falha 42501 pela ausencia da policy.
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
    // Desde a 0014 nao ha policy de INSERT em project_members para authenticated:
    // o convite passa pelo servidor. B nao pode se adicionar sozinho.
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
    // Sem policy de INSERT em project_members (0014), C nao cria linha de
    // owner nem de outro membro pelo cliente.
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

    // C volta a ser membro para os testes seguintes. O convite agora passa
    // pelo servidor (service_role, POST /api/projects/[id]/share): o cliente
    // de A ja nao insere em project_members (0014).
    const { error: rejoinError } = await admin
      .from("project_members")
      .insert({ project_id: projectId, user_id: member.id, role: "member" });
    assert.equal(rejoinError, null, `nao foi possivel re-convidar C: ${rejoinError?.message}`);

    // E o proprio C nao consegue se re-adicionar: sem policy de INSERT, 42501.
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

  test("A le e altera a propria skill e o proprio material", async () => {
    const { data: skills, error: readError } = await owner.client
      .from("skills")
      .select("id, name")
      .eq("id", skillId);
    assert.equal(readError, null);
    assert.equal(skills?.length, 1, "A nao enxerga a propria skill");

    const { data: updated, error: updateError } = await owner.client
      .from("skills")
      .update({ summary: "Resumo editado pelo dono" })
      .eq("id", skillId)
      .select("id");
    assert.equal(updateError, null, `A nao pode editar a propria skill: ${updateError?.message}`);
    assert.equal(updated?.length, 1, "A nao afetou a propria skill");

    const { data: skill } = await admin.from("skills").select("summary").eq("id", skillId).single();
    assert.equal(skill?.summary, "Resumo editado pelo dono", "a skill de A nao foi editada");

    const { data: materials, error: materialReadError } = await owner.client
      .from("skill_materials")
      .select("id")
      .eq("id", skillMaterialId);
    assert.equal(materialReadError, null);
    assert.equal(materials?.length, 1, "A nao enxerga o proprio material");

    const { data: updatedMaterial, error: materialUpdateError } = await owner.client
      .from("skill_materials")
      .update({ sort_order: 3 })
      .eq("id", skillMaterialId)
      .select("id");
    assert.equal(materialUpdateError, null, `A nao pode editar o proprio material: ${materialUpdateError?.message}`);
    assert.equal(updatedMaterial?.length, 1, "A nao afetou o proprio material");
  });

  test("B nao le as skills nem os materiais de A", async () => {
    const { data: skills, error } = await stranger.client.from("skills").select("id").eq("id", skillId);
    assert.equal(error, null);
    assert.equal(skills?.length, 0, "B leu a skill de A");

    const { data: materials, error: materialError } = await stranger.client
      .from("skill_materials")
      .select("id")
      .eq("id", skillMaterialId);
    assert.equal(materialError, null);
    assert.equal(materials?.length, 0, "B leu o material de A");
  });

  test("B nao altera nem apaga a skill e o material de A", async () => {
    // Mesma semantica do Postgres sob RLS: UPDATE/DELETE que casa 0 linhas
    // visiveis nao da erro, afeta 0 linhas. A prova e o resultado e o valor
    // intacto, verificado com service_role. O valor de referencia e lido aqui:
    // o teste nao depende do que outro teste deixou no material.
    const { data: materialBefore, error: beforeError } = await admin
      .from("skill_materials")
      .select("sort_order")
      .eq("id", skillMaterialId)
      .single();
    assert.equal(beforeError, null);

    const { data: updatedSkill, error: skillUpdateError } = await stranger.client
      .from("skills")
      .update({ name: " Sequestrada " })
      .eq("id", skillId)
      .select("id");
    assert.equal(skillUpdateError, null, `UPDATE de skill falhou com erro: ${skillUpdateError?.message}`);
    assert.equal(updatedSkill?.length ?? 0, 0, "B alterou a skill de A");

    const { data: deletedSkill, error: skillDeleteError } = await stranger.client
      .from("skills")
      .delete()
      .eq("id", skillId)
      .select("id");
    assert.equal(skillDeleteError, null, `DELETE de skill falhou com erro: ${skillDeleteError?.message}`);
    assert.equal(deletedSkill?.length ?? 0, 0, "B apagou a skill de A");

    const { data: updatedMaterial, error: materialUpdateError } = await stranger.client
      .from("skill_materials")
      .update({ sort_order: 999 })
      .eq("id", skillMaterialId)
      .select("id");
    assert.equal(materialUpdateError, null, `UPDATE de material falhou com erro: ${materialUpdateError?.message}`);
    assert.equal(updatedMaterial?.length ?? 0, 0, "B alterou o material de A");

    const { data: deletedMaterial, error: materialDeleteError } = await stranger.client
      .from("skill_materials")
      .delete()
      .eq("id", skillMaterialId)
      .select("id");
    assert.equal(materialDeleteError, null, `DELETE de material falhou com erro: ${materialDeleteError?.message}`);
    assert.equal(deletedMaterial?.length ?? 0, 0, "B apagou o material de A");

    const { data: skill } = await admin.from("skills").select("name").eq("id", skillId).single();
    assert.equal(skill?.name, "Skill RLS", "o nome da skill de A foi alterado por B");

    const { data: material } = await admin
      .from("skill_materials")
      .select("sort_order")
      .eq("id", skillMaterialId)
      .single();
    assert.equal(
      material?.sort_order,
      materialBefore?.sort_order,
      "o material de A foi alterado por B",
    );
  });

  test("B nao consegue inserir material na skill de A", async () => {
    // A policy de INSERT de skill_materials (with check owns_skill(skill_id))
    // continua valendo: B nao insere material na skill de A.
    const { error } = await stranger.client.from("skill_materials").insert({
      skill_id: skillId,
      label: "Forged",
      storage_path: `${stranger.id}/${skillId}/forged.png`,
    });
    assert.ok(error, "B conseguiu inserir material na skill de A");
    assert.equal(error.code, "42501");

    const { data: forged } = await admin.from("skill_materials").select("id").eq("label", "Forged");
    assert.equal(forged?.length, 0, "o material forjado por B sobrou no banco");
  });

  test("o decimo material de A e recusado pelo trigger", async () => {
    // O cenario ja tem 1 material. Insere mais 8 via service_role -> 9; o
    // decimo deve ser barrado pelo trigger enforce_skill_materials_limit.
    for (let i = 2; i <= 9; i += 1) {
      const { error } = await admin.from("skill_materials").insert({
        skill_id: skillId,
        label: `Image${i}`,
        storage_path: `${owner.id}/${skillId}/m${i}.png`,
      });
      assert.equal(error, null, `falha ao inserir o ${i}º material: ${error?.message}`);
    }

    const { error: tenthError } = await admin.from("skill_materials").insert({
      skill_id: skillId,
      label: "Image10",
      storage_path: `${owner.id}/${skillId}/m10.png`,
    });
    assert.ok(tenthError, "o 10º material foi aceito");
    assert.match(tenthError.message, /9 materiais/, "a falha nao veio do limite de 9 materiais");

    const { data: tenth } = await admin.from("skill_materials").select("id").eq("label", "Image10");
    assert.equal(tenth?.length, 0, "o 10º material sobrou no banco");

    // Remove so os 8 extras, preservando o material do cenario.
    await admin.from("skill_materials").delete().eq("skill_id", skillId).neq("id", skillMaterialId);
  });

  test("B nao le nem apaga o objeto do bucket skills de A", async () => {
    const { data: downloaded, error: downloadError } = await stranger.client.storage
      .from("skills")
      .download(skillObjectPath);
    assert.ok(downloadError, "B conseguiu baixar o objeto de A");
    assert.equal(downloaded, null, "B recebeu o objeto de A");

    // anon tambem nao le (bucket privado, policies só para authenticated).
    const { data: anonDownload, error: anonError } = await anon.storage.from("skills").download(skillObjectPath);
    assert.ok(anonError, "anon conseguiu baixar o objeto de A");
    assert.equal(anonDownload, null, "anon recebeu o objeto de A");

    // DELETE negado pode devolver sucesso com lista vazia: a prova e o objeto
    // continuar acessivel com service_role.
    await stranger.client.storage.from("skills").remove([skillObjectPath]);
    const { data: stillThere, error: readBackError } = await admin.storage.from("skills").download(skillObjectPath);
    assert.equal(readBackError, null, `falha ao reler o objeto com service_role: ${readBackError?.message}`);
    assert.ok(stillThere, "B apagou o objeto de A");
  });

  test("B nao insere skill com owner_id de A", async () => {
    const { error } = await stranger.client.from("skills").insert({
      owner_id: owner.id,
      name: "Skill forjada",
      summary: "Resumo forjado",
    });
    assert.ok(error, "B conseguiu criar skill com owner_id de A");
    assert.equal(error.code, "42501");

    const { data: rows } = await admin
      .from("skills")
      .select("id")
      .eq("owner_id", owner.id)
      .eq("name", "Skill forjada");
    assert.equal(rows?.length, 0, "a skill forjada por B sobrou no banco");
  });

  test("A nao transfere a propria skill para B", async () => {
    const { error } = await owner.client.from("skills").update({ owner_id: stranger.id }).eq("id", skillId);
    assert.ok(error, "A transferiu a skill para B");
    assert.equal(error.code, "42501");

    const { data: skill } = await admin.from("skills").select("owner_id").eq("id", skillId).single();
    assert.equal(skill?.owner_id, owner.id, "a posse da skill mudou");
  });

  test("A nao move material para a skill de B", async () => {
    const { error } = await owner.client
      .from("skill_materials")
      .update({ skill_id: strangerSkillId })
      .eq("id", skillMaterialId);
    assert.ok(error, "A moveu o material para a skill de B");
    assert.equal(error.code, "42501");

    const { data: material } = await admin
      .from("skill_materials")
      .select("skill_id")
      .eq("id", skillMaterialId)
      .single();
    assert.equal(material?.skill_id, skillId, "o material mudou de skill");
  });

  test("anon nao le nem insere em skills e skill_materials", async () => {
    const { data: skills, error: skillsReadError } = await anon
      .from("skills")
      .select("id")
      .eq("id", skillId);
    assert.ok(skillsReadError, "anon leu skills");
    assert.equal(skillsReadError.code, "42501");
    assert.equal(skills, null, "anon recebeu linhas de skills");

    const { data: materials, error: materialsReadError } = await anon
      .from("skill_materials")
      .select("id")
      .eq("id", skillMaterialId);
    assert.ok(materialsReadError, "anon leu skill_materials");
    assert.equal(materialsReadError.code, "42501");
    assert.equal(materials, null, "anon recebeu linhas de skill_materials");

    const { error: skillInsertError } = await anon.from("skills").insert({
      owner_id: owner.id,
      name: "Skill anon",
      summary: "Resumo anon",
    });
    assert.ok(skillInsertError, "anon inseriu em skills");
    assert.equal(skillInsertError.code, "42501");

    const { error: materialInsertError } = await anon.from("skill_materials").insert({
      skill_id: skillId,
      label: "Anon1",
      storage_path: `${owner.id}/${skillId}/anon.png`,
    });
    assert.ok(materialInsertError, "anon inseriu em skill_materials");
    assert.equal(materialInsertError.code, "42501");
  });

  test("B nao escreve no bucket skills de A e anon nao faz upload", async () => {
    const forgedPath = `${owner.id}/${skillId}/injected.png`;

    const { error: insertError } = await stranger.client.storage
      .from("skills")
      .upload(forgedPath, Buffer.from("x"), { contentType: "image/png" });
    assert.ok(insertError, "B fez upload na pasta de A");

    const { error: upsertError } = await stranger.client.storage
      .from("skills")
      .upload(skillObjectPath, Buffer.from("x"), { contentType: "image/png", upsert: true });
    assert.ok(upsertError, "B sobrescreveu objeto de A");

    const { data: listed, error: listError } = await stranger.client.storage
      .from("skills")
      .list(`${owner.id}/${skillId}`);
    assert.equal(listError, null, `falha inesperada ao listar: ${listError?.message}`);
    assert.equal(listed?.length ?? 0, 0, "B listou a pasta de A");

    const { error: anonError } = await anon.storage
      .from("skills")
      .upload(`${stranger.id}/anon.png`, Buffer.from("x"), { contentType: "image/png" });
    assert.ok(anonError, "anon fez upload no bucket skills");

    const { data: stillThere, error: readError } = await admin.storage
      .from("skills")
      .download(skillObjectPath);
    assert.equal(readError, null, `falha ao reler o objeto de A: ${readError?.message}`);
    assert.ok(stillThere, "o objeto de A foi alterado");
  });

  test("UPDATE de skill_id nao burla o limite de 9 materiais", async () => {
    // skillId tem 1 material; cria uma skill de A com exatamente 9 e tenta
    // mover o material para ela no mesmo UPDATE (com path ajustado). O trigger
    // agora cobre UPDATE de skill_id, entao a 10ª linha deve ser recusada.
    const { data: full, error: fullError } = await admin
      .from("skills")
      .insert({ owner_id: owner.id, name: "Skill cheia", summary: "Nove materiais" })
      .select("id")
      .single();
    assert.equal(fullError, null, `nao foi possivel criar a skill cheia: ${fullError?.message}`);
    const fullId = full.id;

    for (let i = 1; i <= 9; i += 1) {
      const { error } = await admin.from("skill_materials").insert({
        skill_id: fullId,
        label: `F${i}`,
        storage_path: `${owner.id}/${fullId}/f${i}.png`,
      });
      assert.equal(error, null, `falha ao inserir F${i}: ${error?.message}`);
    }

    const { error: moveError } = await owner.client
      .from("skill_materials")
      .update({ skill_id: fullId, storage_path: `${owner.id}/${fullId}/moved.png` })
      .eq("id", skillMaterialId);
    assert.ok(moveError, "UPDATE de skill_id burlou o limite de 9 materiais");
    assert.match(moveError.message, /9 materiais/, "a falha nao veio do limite");

    const { data: material } = await admin
      .from("skill_materials")
      .select("skill_id")
      .eq("id", skillMaterialId)
      .single();
    assert.equal(material?.skill_id, skillId, "o material mudou de skill");

    await admin.from("skills").delete().eq("id", fullId);
  });

  test("path forjado de material e de capa e recusado", async () => {
    const { error: foreignError } = await stranger.client.from("skill_materials").insert({
      skill_id: strangerSkillId,
      label: "ForgedPath",
      storage_path: `${owner.id}/${skillId}/forged.png`,
    });
    assert.ok(foreignError, "B gravou um path de A em material proprio");
    assert.match(foreignError.message, /Caminho de material/, "a falha nao veio do trigger de path");

    const { data: forged } = await admin
      .from("skill_materials")
      .select("id")
      .eq("label", "ForgedPath");
    assert.equal(forged?.length, 0, "o material com path forjado sobrou no banco");

    const { error: coverError } = await owner.client
      .from("skills")
      .update({ cover_path: `${owner.id}/00000000-0000-0000-0000-000000000000/cover.png` })
      .eq("id", skillId);
    assert.ok(coverError, "capa apontando para outra skill foi aceita");

    const { data: skill } = await admin.from("skills").select("cover_path").eq("id", skillId).single();
    assert.equal(skill?.cover_path, null, "a capa de A mudou para um path forjado");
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

  test("subscriptions (0014): A le so a propria linha; B e anon nao leem; cliente nao escreve", async () => {
    const subscriptionKey = `rls-test-sub-${owner.id}`;
    const { error: seedError } = await admin.from("subscriptions").insert({
      subscription_key: subscriptionKey,
      user_id: owner.id,
      plan: "essencial",
      status: "active",
      access_until: "2099-01-01T00:00:00.000Z",
    });
    assert.equal(seedError, null, `nao foi possivel criar a assinatura do cenario: ${seedError?.message}`);

    try {
      const { data: own, error: ownError } = await owner.client
        .from("subscriptions")
        .select("subscription_key")
        .eq("subscription_key", subscriptionKey);
      assert.equal(ownError, null, `A nao pode ler a propria assinatura: ${ownError?.message}`);
      assert.equal(own?.length, 1, "A nao le a propria assinatura");

      const { data: other, error: otherError } = await stranger.client
        .from("subscriptions")
        .select("subscription_key")
        .eq("subscription_key", subscriptionKey);
      assert.equal(otherError, null);
      assert.equal(other?.length ?? 0, 0, "B leu a assinatura de A");

      const { data: anonRows, error: anonError } = await anon
        .from("subscriptions")
        .select("subscription_key")
        .eq("subscription_key", subscriptionKey);
      assert.ok(
        anonError ? anonError.code === "42501" : (anonRows?.length ?? 0) === 0,
        "anon leu a assinatura",
      );

      // Sem grant de escrita para authenticated: a escrita falha com 42501.
      const { error: updateError } = await owner.client
        .from("subscriptions")
        .update({ status: "canceled" })
        .eq("subscription_key", subscriptionKey);
      assert.equal(updateError?.code, "42501", "A alterou a propria assinatura pelo cliente");

      const { error: insertError } = await owner.client
        .from("subscriptions")
        .insert({ subscription_key: `${subscriptionKey}-forjada`, status: "active", user_id: owner.id });
      assert.equal(insertError?.code, "42501", "A inseriu assinatura pelo cliente");

      const { data: still } = await admin
        .from("subscriptions")
        .select("status")
        .eq("subscription_key", subscriptionKey)
        .single();
      assert.equal(still?.status, "active", "a assinatura de A foi alterada");
    } finally {
      await admin.from("subscriptions").delete().eq("subscription_key", subscriptionKey);
    }
  });

  test("billing_events (0014): nenhum cliente le nem escreve", async () => {
    const eventKey = `rls-test-evt-${owner.id}`;
    const { error: seedError } = await admin
      .from("billing_events")
      .insert({ event_key: eventKey, event_type: "order_approved" });
    assert.equal(seedError, null, `nao foi possivel criar o evento do cenario: ${seedError?.message}`);

    try {
      const clients = [owner.client, stranger.client, anon] as const;
      for (const client of clients) {
        const { data, error } = await client
          .from("billing_events")
          .select("event_key")
          .eq("event_key", eventKey);
        assert.ok(
          error ? error.code === "42501" : (data?.length ?? 0) === 0,
          "um cliente leu billing_events",
        );
      }

      const { error: insertError } = await owner.client
        .from("billing_events")
        .insert({ event_key: `${eventKey}-forjado`, event_type: "order_approved" });
      assert.equal(insertError?.code, "42501", "A inseriu evento de cobranca pelo cliente");
    } finally {
      await admin.from("billing_events").delete().eq("event_key", eventKey);
    }
  });
});
