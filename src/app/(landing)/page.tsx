import type { Metadata } from "next";
import Link from "next/link";

import { billingMessages } from "@/i18n/messages/app-billing";

import { ComposerDemo } from "./ComposerDemo";

// Nomes, preços e recursos dos planos vêm do mesmo texto que a tela de assinatura usa.
const billing = billingMessages["pt-BR"];

// Todo o texto da página fica aqui, preparado para tradução.
const copy = {
  meta: {
    title: "Palette Studio: mesmo personagem em toda cena",
    description:
      `Estúdio de imagem e vídeo com IA. Assinatura a partir de ${billing.prices.essencial}; as gerações são pagas na sua conta Runware.`,
  },
  brand: {
    logoSrc: "/brand/web/primary-logo.png",
    logoAlt: "Palette Studio",
    href: "/",
  },
  actions: {
    primary: "Criar conta",
    primaryHref: "/app/signup",
    secondary: "Entrar",
    secondaryHref: "/app/login",
  },
  hero: {
    title: "Mesmo personagem em toda cena.",
    lead: `Imagem e vídeo com IA. Assinatura a partir de ${billing.prices.essencial}, e cada geração paga direto à Runware.`,
  },
  demo: {
    label: "Composer de exemplo",
    groupLabel: "Elementos para citar no prompt",
    promptPrefix: "Mesma cena com",
    promptEmpty: "escolha um elemento",
    promptSuffix: ".",
    caption: "Ilustração de demonstração, não é geração real.",
    chips: [
      {
        key: "personagem",
        tag: "@personagem",
        scene: "/hero/scene-1.svg",
        alt: "Ilustração: paisagem ao pôr do sol",
      },
      {
        key: "locacao",
        tag: "@locação",
        scene: "/hero/scene-2.svg",
        alt: "Ilustração: cidade neon à noite",
      },
      {
        key: "objeto",
        tag: "@objeto",
        scene: "/hero/scene-3.svg",
        alt: "Ilustração: aurora sobre montanhas",
      },
    ],
  },
  pain: {
    title: "Cada geração devolve um rosto diferente.",
    text: "Sem um elemento fixo, o personagem muda de uma cena para outra. E cada tentativa de acertar o rosto custa outra geração.",
  },
  elements: {
    title: "Personagens, locações e objetos que se repetem.",
    text: "Cadastre cada elemento uma vez e cite-o com @ no prompt. Cada um tem um status de produção, para você saber o que já está pronto.",
    statusLabel: "Status de produção",
    statuses: [
      "Sem status",
      "Em andamento",
      "Aprovado",
      "Precisa de revisão",
      "Rejeitado",
    ],
  },
  studio: {
    title: "Receitas para repetir um resultado. Projetos para guardar a produção.",
    skills: {
      title: "Skills",
      text: "Prompt, materiais de exemplo e guia de uso, para repetir um resultado quando quiser. Disponível no plano Completo.",
    },
    projects: {
      title: "Projetos e galeria",
      text: "Projetos para separar cada produção, e uma galeria para organizar cada geração.",
    },
  },
  cost: {
    title: "Uma assinatura pelo estúdio. As gerações, direto à Runware.",
    text: "A assinatura mensal dá acesso ao Palette Studio. Cada geração é cobrada à parte, na sua conta Runware, sem créditos intermediários. O preço é estimado a partir dos valores publicados pela Runware.",
    plans: [
      {
        key: "essencial",
        name: billing.planNames.essencial,
        price: billing.prices.essencial,
        features: billing.essencialFeatures,
      },
      {
        key: "completo",
        name: billing.planNames.completo,
        price: billing.prices.completo,
        features: billing.completoFeatures,
      },
    ],
    note: "Você assina dentro do estúdio, depois de criar a conta.",
  },
  steps: {
    title: "Quatro passos para começar.",
    items: [
      {
        title: "Crie sua conta aqui",
        text: "Cadastre-se no Palette Studio.",
      },
      {
        title: "Assine um plano",
        text: `Essencial por ${billing.prices.essencial} ou Completo por ${billing.prices.completo}.`,
      },
      {
        title: "Crie sua conta e coloque créditos na Runware",
        text: "Cadastre-se em runware.ai, gere uma chave de API e coloque créditos. O saldo fica na sua conta Runware.",
      },
      {
        title: "Cole sua chave",
        text: "Conecte a chave no Palette Studio. Ela fica guardada no Supabase Vault.",
      },
    ],
  },
  faq: {
    title: "Perguntas frequentes",
    items: [
      {
        question: "Preciso de chave Runware?",
        answer:
          "Sim. Cada geração é cobrada na sua conta Runware, então é nela que você conecta a chave.",
      },
      {
        question: "O Palette Studio cobra mensalidade?",
        answer: `Sim: ${billing.prices.essencial} no plano Essencial ou ${billing.prices.completo} no Completo. ${billing.manageBody}`,
      },
      {
        question: "As gerações estão incluídas na assinatura?",
        answer: "Não. Cada geração é cobrada à parte pela Runware, do saldo da sua conta.",
      },
      {
        question: "Onde fica minha chave?",
        answer: "No Supabase Vault.",
      },
    ],
  },
  closing: {
    title: "Crie sua conta e comece sua produção.",
    text: "Assine um plano, conecte sua chave Runware e organize o projeto no mesmo lugar.",
  },
  footer: {
    text: "Estúdio de imagem e vídeo com IA.",
    navLabel: "Rodapé",
  },
};

export const metadata: Metadata = {
  title: copy.meta.title,
  description: copy.meta.description,
};

export default function ConhecaPage() {
  return (
    <>
      <header className="cn-header">
        <div className="cn-container cn-header-row">
          <Link href={copy.brand.href} className="cn-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={copy.brand.logoSrc} alt={copy.brand.logoAlt} width={160} height={32} />
          </Link>
          <Link href={copy.actions.secondaryHref} className="cn-link">
            {copy.actions.secondary}
          </Link>
        </div>
      </header>

      <main id="conteudo">
        <section className="cn-hero" aria-labelledby="cn-hero-title">
          <div className="cn-container cn-hero-row">
            <div className="cn-hero-copy">
              <h1 id="cn-hero-title">{copy.hero.title}</h1>
              <p className="cn-lead">{copy.hero.lead}</p>
              <div className="cn-actions">
                <Link href={copy.actions.primaryHref} className="cn-button cn-button-primary">
                  {copy.actions.primary}
                </Link>
                <Link href={copy.actions.secondaryHref} className="cn-button cn-button-secondary">
                  {copy.actions.secondary}
                </Link>
              </div>
            </div>
            <ComposerDemo {...copy.demo} />
          </div>
        </section>

        <section className="cn-section" aria-labelledby="cn-pain">
          <div className="cn-container">
            <div className="cn-narrow">
              <h2 id="cn-pain" className="cn-statement">
                {copy.pain.title}
              </h2>
              <p className="cn-body">{copy.pain.text}</p>
            </div>
          </div>
        </section>

        <section className="cn-section cn-band" aria-labelledby="cn-elements">
          <div className="cn-container cn-split">
            <h2 id="cn-elements" className="cn-statement">
              {copy.elements.title}
            </h2>
            <div>
              <p className="cn-body">{copy.elements.text}</p>
              <h3 className="cn-label">{copy.elements.statusLabel}</h3>
              <ol className="cn-statuses">
                {copy.elements.statuses.map((status) => (
                  <li key={status}>{status}</li>
                ))}
              </ol>
            </div>
          </div>
        </section>

        <section className="cn-section" aria-labelledby="cn-studio">
          <div className="cn-container">
            <h2 id="cn-studio" className="cn-h2">
              {copy.studio.title}
            </h2>
            <div className="cn-columns">
              <article className="cn-column">
                <h3 className="cn-h3">{copy.studio.skills.title}</h3>
                <p className="cn-body">{copy.studio.skills.text}</p>
              </article>
              <article className="cn-column">
                <h3 className="cn-h3">{copy.studio.projects.title}</h3>
                <p className="cn-body">{copy.studio.projects.text}</p>
              </article>
            </div>
          </div>
        </section>

        <section className="cn-section cn-band" aria-labelledby="cn-cost">
          <div className="cn-container">
            <div className="cn-narrow">
              <h2 id="cn-cost" className="cn-statement">
                {copy.cost.title}
              </h2>
              <p className="cn-body">{copy.cost.text}</p>
            </div>
            <div className="cn-columns">
              {copy.cost.plans.map((plan) => (
                <article key={plan.key} className="cn-column">
                  <h3 className="cn-h3">{plan.name}</h3>
                  <p className="cn-price">{plan.price}</p>
                  <ul className="cn-features">
                    {plan.features.map((feature) => (
                      <li key={feature}>{feature}</li>
                    ))}
                  </ul>
                </article>
              ))}
            </div>
            <p className="cn-small cn-plans-note">{copy.cost.note}</p>
          </div>
        </section>

        <section className="cn-section" aria-labelledby="cn-steps">
          <div className="cn-container cn-split">
            <h2 id="cn-steps" className="cn-h2">
              {copy.steps.title}
            </h2>
            <ol className="cn-steps">
              {copy.steps.items.map((step, index) => (
                <li key={step.title}>
                  <span className="cn-step-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <div>
                    <h3 className="cn-h3">{step.title}</h3>
                    <p className="cn-body">{step.text}</p>
                  </div>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section className="cn-section" aria-labelledby="cn-faq">
          <div className="cn-container cn-narrow">
            <h2 id="cn-faq" className="cn-h2">
              {copy.faq.title}
            </h2>
            <div className="cn-faq">
              {copy.faq.items.map((item) => (
                <details key={item.question} className="cn-faq-item">
                  <summary>{item.question}</summary>
                  <p className="cn-body">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="cn-section cn-closing" aria-labelledby="cn-closing">
          <div className="cn-container cn-narrow">
            <h2 id="cn-closing" className="cn-statement">
              {copy.closing.title}
            </h2>
            <p className="cn-body">{copy.closing.text}</p>
            <div className="cn-actions">
              <Link href={copy.actions.primaryHref} className="cn-button cn-button-primary">
                {copy.actions.primary}
              </Link>
              <Link href={copy.actions.secondaryHref} className="cn-button cn-button-secondary">
                {copy.actions.secondary}
              </Link>
            </div>
          </div>
        </section>
      </main>

      <footer className="cn-footer">
        <div className="cn-container cn-footer-row">
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src={copy.brand.logoSrc} alt={copy.brand.logoAlt} width={120} height={24} />
          <p className="cn-small">{copy.footer.text}</p>
          <nav aria-label={copy.footer.navLabel} className="cn-footer-nav">
            <Link href={copy.actions.secondaryHref} className="cn-link">
              {copy.actions.secondary}
            </Link>
            <Link href={copy.actions.primaryHref} className="cn-link">
              {copy.actions.primary}
            </Link>
          </nav>
        </div>
      </footer>
    </>
  );
}
