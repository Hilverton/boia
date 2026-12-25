import type { Metadata } from "next";
import Link from "next/link";
import {
  BookOpen,
  FolderOpen,
  Images,
  KeyRound,
  Receipt,
  Repeat2,
  Shapes,
  UsersRound,
  Wallet,
} from "lucide-react";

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
    lead: "Imagem e vídeo com IA, pagando cada geração direto à Runware.",
  },
  demo: {
    label: "Composer de exemplo",
    groupLabel: "Elementos para citar no prompt",
    promptPrefix: "Mesma cena com",
    promptEmpty: "escolha um elemento",
    promptSuffix: ".",
    caption: "Imagens de elementos cadastrados no Palette Studio.",
    chips: [
      {
        key: "personagem",
        tag: "@personagem",
        scene: "/landing/personagem.jpg",
        alt: "Personagem gerado: cachorro em 3D",
      },
      {
        key: "locacao",
        tag: "@locação",
        scene: "/landing/locacao.jpg",
        alt: "Locação gerada: sala de estar em vários ângulos",
      },
      {
        key: "objeto",
        tag: "@objeto",
        scene: "/landing/objeto.jpg",
        alt: "Objeto gerado: carrinho vermelho",
      },
    ],
  },
  nav: {
    label: "Seções",
    items: [
      { label: "Como funciona", href: "#como-funciona" },
      { label: "Planos", href: "#planos" },
      { label: "Perguntas", href: "#perguntas" },
    ],
  },
  priceTile: {
    lead: "Assinatura a partir de",
    price: billing.prices.essencial,
    note: "As gerações são pagas à parte, na sua conta Runware.",
  },
  tagsTile: {
    title: "Cite com @",
    text: "Cadastre o elemento uma vez e use em qualquer cena.",
  },
  pain: {
    title: "Cada geração devolve um rosto diferente.",
    items: [
      { icon: UsersRound, title: "O personagem muda", text: "Sem um elemento fixo, o rosto varia de cena para cena." },
      { icon: Repeat2, title: "Tentar de novo custa", text: "Cada tentativa de acertar o rosto é outra geração paga." },
      { icon: Shapes, title: "O material se espalha", text: "Referências, prompts e resultados ficam em lugares diferentes." },
    ],
  },
  elements: {
    title: "Personagens, locações e objetos que se repetem.",
    shot: {
      src: "/landing/elementos.jpg",
      mobileSrc: "/landing/elementos-mobile.jpg",
      alt: "Tela Meus Elementos: cachorro, gata, carrinho, sala, pote de biscoitos, mesa e almofadas, todos aprovados.",
    },
    features: [
      { icon: UsersRound, title: "Elementos", text: "Cite com @ no prompt." },
      { icon: BookOpen, title: "Skills", text: "Receitas para repetir um resultado. No plano Completo." },
      { icon: FolderOpen, title: "Projetos", text: "Separe cada produção." },
      { icon: Images, title: "Galeria", text: "Organize cada geração." },
    ],
  },
  trust: {
    title: "Sua chave, sua conta, seu saldo.",
    items: [
      { icon: KeyRound, title: "Chave no cofre", text: "A chave Runware fica guardada no Supabase Vault." },
      { icon: Receipt, title: "Cobrança direta", text: "Cada geração é cobrada pela Runware, na sua conta." },
      { icon: Wallet, title: "Sem créditos do estúdio", text: "O saldo nunca passa pelo Palette Studio." },
    ],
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
        text: "Essencial ou Completo, dentro do estúdio.",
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
          <nav aria-label={copy.nav.label} className="cn-nav">
            {copy.nav.items.map((item) => (
              <a key={item.href} href={item.href} className="cn-nav-link">
                {item.label}
              </a>
            ))}
          </nav>
          <div className="cn-header-actions">
            <Link href={copy.actions.secondaryHref} className="cn-button cn-button-secondary">
              {copy.actions.secondary}
            </Link>
            <Link href={copy.actions.primaryHref} className="cn-button cn-button-primary">
              {copy.actions.primary}
            </Link>
          </div>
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
            <div className="cn-mosaic">
              <ComposerDemo {...copy.demo} />
              <div className="cn-tiles">
                <div className="cn-tile cn-tile-accent">
                  <p>{copy.priceTile.lead}</p>
                  <p className="cn-tile-figure">{copy.priceTile.price}</p>
                  <p>{copy.priceTile.note}</p>
                </div>
                <div className="cn-tile">
                  <p className="cn-h3">{copy.tagsTile.title}</p>
                  <p className="cn-small">{copy.tagsTile.text}</p>
                </div>
              </div>
            </div>
          </div>
        </section>

        <section className="cn-section" aria-labelledby="cn-pain">
          <div className="cn-container">
            <h2 id="cn-pain" className="cn-h2 cn-center">
              {copy.pain.title}
            </h2>
            <ul className="cn-trio">
              {copy.pain.items.map(({ icon: Icon, title, text }) => (
                <li key={title}>
                  <Icon className="cn-icon" aria-hidden="true" />
                  <h3 className="cn-h3">{title}</h3>
                  <p className="cn-body">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section className="cn-section cn-band" aria-labelledby="cn-elements">
          <div className="cn-container">
            <h2 id="cn-elements" className="cn-h2">
              {copy.elements.title}
            </h2>
            <picture className="cn-shot">
              <source media="(max-width: 640px)" srcSet={copy.elements.shot.mobileSrc} width={960} height={2572} />
              <img src={copy.elements.shot.src} alt={copy.elements.shot.alt} width={1920} height={1302} loading="lazy" />
            </picture>
            <ul className="cn-quad">
              {copy.elements.features.map(({ icon: Icon, title, text }) => (
                <li key={title} className="cn-card">
                  <Icon className="cn-icon" aria-hidden="true" />
                  <h3 className="cn-h3">{title}</h3>
                  <p className="cn-small">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="como-funciona" className="cn-section" aria-labelledby="cn-steps">
          <div className="cn-container cn-how">
            <div className="cn-how-head">
              <h2 id="cn-steps" className="cn-h2">
                {copy.steps.title}
              </h2>
              <div className="cn-actions">
                <Link href={copy.actions.primaryHref} className="cn-button cn-button-primary">
                  {copy.actions.primary}
                </Link>
              </div>
            </div>
            <ol className="cn-steps">
              {copy.steps.items.map((step, index) => (
                <li key={step.title} className="cn-card">
                  <span className="cn-step-number" aria-hidden="true">
                    {index + 1}
                  </span>
                  <h3 className="cn-h3">{step.title}</h3>
                  <p className="cn-small">{step.text}</p>
                </li>
              ))}
            </ol>
          </div>
        </section>

        <section id="planos" className="cn-section cn-band" aria-labelledby="cn-cost">
          <div className="cn-container">
            <div className="cn-narrow">
              <h2 id="cn-cost" className="cn-statement">
                {copy.cost.title}
              </h2>
              <p className="cn-body">{copy.cost.text}</p>
            </div>
            <div className="cn-plans">
              {copy.cost.plans.map((plan) => (
                <article key={plan.key} className={`cn-card cn-plan cn-plan-${plan.key}`}>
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

        <section className="cn-section" aria-labelledby="cn-trust">
          <div className="cn-container">
            <h2 id="cn-trust" className="cn-h2 cn-center">
              {copy.trust.title}
            </h2>
            <ul className="cn-trio cn-trio-cards">
              {copy.trust.items.map(({ icon: Icon, title, text }) => (
                <li key={title} className="cn-card">
                  <Icon className="cn-icon" aria-hidden="true" />
                  <h3 className="cn-h3">{title}</h3>
                  <p className="cn-small">{text}</p>
                </li>
              ))}
            </ul>
          </div>
        </section>

        <section id="perguntas" className="cn-section" aria-labelledby="cn-faq">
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

        <section className="cn-closing" aria-labelledby="cn-closing">
          <div className="cn-container">
            <div className="cn-closing-block">
              <h2 id="cn-closing" className="cn-h2">
                {copy.closing.title}
              </h2>
              <div>
                <p>{copy.closing.text}</p>
                <div className="cn-actions">
                  <Link href={copy.actions.primaryHref} className="cn-button cn-button-ink">
                    {copy.actions.primary}
                  </Link>
                  <Link href={copy.actions.secondaryHref} className="cn-button cn-button-onaccent">
                    {copy.actions.secondary}
                  </Link>
                </div>
              </div>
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
