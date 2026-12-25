import type { Metadata } from "next";
import Link from "next/link";

import { billingMessages } from "@/i18n/messages/app-billing";

import { ComposerDemo } from "./ComposerDemo";

// Nomes, preços e recursos dos planos vêm do mesmo texto que a tela de assinatura usa.
const billing = billingMessages["pt-BR"];

// Todo o texto da página fica aqui, preparado para tradução.
const copy = {
  meta: {
    title: "Palette Studio: o mesmo rosto em todas as cenas",
    description:
      `Crie imagens e vídeos com IA e reaproveite personagens, locações e objetos. Planos a partir de ${billing.prices.essencial}.`,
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
    title: "Seu personagem, igual em toda cena.",
    lead: "Guarde o personagem uma vez e chame pelo @ no próximo prompt.",
  },
  demo: {
    label: "Experimente citar um elemento",
    groupLabel: "Elementos para citar no prompt",
    promptPrefix: "Na próxima cena, coloque",
    promptEmpty: "quem você quiser",
    promptSuffix: ".",
    caption: "Estes três foram cadastrados no Palette Studio.",
    help: "Toque num @ para trocar.",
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
  pain: {
    title: "Você acerta o rosto. Na cena seguinte, ele muda.",
    items: [
      { title: "Outra pessoa a cada vez", text: "Sem uma referência fixa, o rosto varia de uma cena para outra." },
      { title: "Cada tentativa é paga", text: "Gerar de novo para acertar o rosto custa outra geração." },
      { title: "Referências perdidas", text: "A imagem que funcionou some entre pastas e abas." },
    ],
  },
  elements: {
    title: "Monte seu elenco uma vez.",
    shot: {
      src: "/landing/elementos.jpg",
      mobileSrc: "/landing/elementos-mobile.jpg",
      alt: "Tela Meus Elementos: cachorro, gata, carrinho, sala, pote de biscoitos, mesa e almofadas, todos aprovados.",
    },
    features: [
      { title: "Elementos", text: "Personagens, locações e objetos, cada um com seu @." },
      { title: "Skills", text: "Receitas prontas para repetir um resultado. No plano Completo." },
      { title: "Projetos", text: "Uma pasta para cada produção." },
      { title: "Galeria", text: "Tudo o que você gerou, num lugar só." },
    ],
  },
  trust: {
    title: "O saldo das gerações continua seu.",
    items: [
      { title: "Sua chave, guardada", text: "A chave Runware fica no Supabase Vault." },
      { title: "Cobrança na origem", text: "Quem cobra cada geração é a Runware, na sua conta." },
      { title: "Nada de créditos nossos", text: "O dinheiro das gerações não passa pelo Palette Studio." },
    ],
  },
  cost: {
    title: "Assine o estúdio. Pague as gerações à Runware.",
    text: "A mensalidade libera o estúdio. As gerações saem do seu saldo na Runware, e o preço mostrado é uma estimativa pelos valores que ela publica.",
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
    title: "Do cadastro à primeira cena.",
    items: [
      {
        title: "Crie sua conta",
        text: "Nome, e-mail e senha.",
      },
      {
        title: "Escolha o plano",
        text: "Essencial ou Completo, assinado dentro do estúdio.",
      },
      {
        title: "Abra sua conta na Runware",
        text: "Em runware.ai, coloque créditos e gere uma chave de API.",
      },
      {
        title: "Cole a chave e gere",
        text: "Conecte a chave no estúdio e comece.",
      },
    ],
  },
  faq: {
    title: "Antes de assinar",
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
    title: "Quem vai estar na sua primeira cena?",
    text: "Crie a conta, escolha um plano e cadastre seu primeiro personagem.",
  },
  footer: {
    text: "Imagem e vídeo com IA, com o mesmo elenco.",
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
        </section>

        <section className="cn-section" aria-labelledby="cn-pain">
          <div className="cn-container">
            <h2 id="cn-pain" className="cn-statement">
              {copy.pain.title}
            </h2>
            <dl className="cn-lines">
              {copy.pain.items.map(({ title, text }) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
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
            <dl className="cn-features-row">
              {copy.elements.features.map(({ title, text }) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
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
              {copy.steps.items.map((step) => (
                <li key={step.title}>
                  <h3 className="cn-h3">{step.title}</h3>
                  <p className="cn-body">{step.text}</p>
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
                <article key={plan.key} className={`cn-plan cn-plan-${plan.key}`}>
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
          <div className="cn-container cn-side">
            <h2 id="cn-trust" className="cn-statement">
              {copy.trust.title}
            </h2>
            <dl className="cn-stack">
              {copy.trust.items.map(({ title, text }) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </div>
        </section>

        <section id="perguntas" className="cn-section" aria-labelledby="cn-faq">
          <div className="cn-container cn-side">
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
