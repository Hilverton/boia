"use client";

import Link from "next/link";

import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { useMessages } from "@/i18n/client";
import { billingMessages } from "@/i18n/messages/app-billing";
import { landingMessages } from "@/i18n/messages/app-landing";

import { ComposerDemo } from "./ComposerDemo";

const BRAND = { logoSrc: "/brand/web/primary-logo.png", href: "/" };
const ACTIONS_HREF = { primary: "/app/signup", secondary: "/app/login" };

const DEMO_SCENES: Record<string, string> = {
  personagem: "/landing/personagem.jpg",
  locacao: "/landing/locacao.jpg",
  objeto: "/landing/objeto.jpg",
};

const ELEMENTS_SHOT = {
  src: "/landing/elementos.jpg",
  mobileSrc: "/landing/elementos-mobile.jpg",
};

export function LandingContent() {
  const t = useMessages(landingMessages);
  const billing = useMessages(billingMessages);

  const plans = [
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
  ];

  return (
    <>
      <header className="cn-header">
        <div className="cn-container cn-header-row">
          <Link href={BRAND.href} className="cn-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={BRAND.logoSrc} alt={t.brand.logoAlt} width={160} height={32} />
          </Link>
          <nav aria-label={t.nav.label} className="cn-nav">
            {t.nav.items.map((item) => (
              <a key={item.href} href={item.href} className="cn-nav-link">
                {item.label}
              </a>
            ))}
          </nav>
          <div className="cn-header-actions">
            <LocaleSwitcher />
            <Link href={ACTIONS_HREF.secondary} className="cn-button cn-button-secondary">
              {t.actions.secondary}
            </Link>
            <Link href={ACTIONS_HREF.primary} className="cn-button cn-button-primary">
              {t.actions.primary}
            </Link>
          </div>
        </div>
      </header>

      <main id="conteudo">
        <section className="cn-hero" aria-labelledby="cn-hero-title">
          <div className="cn-hero-copy">
            <h1 id="cn-hero-title">{t.hero.title}</h1>
            <p className="cn-lead">{t.hero.lead}</p>
            <div className="cn-actions">
              <Link href={ACTIONS_HREF.primary} className="cn-button cn-button-primary">
                {t.actions.primary}
              </Link>
              <Link href={ACTIONS_HREF.secondary} className="cn-button cn-button-secondary">
                {t.actions.secondary}
              </Link>
            </div>
          </div>
          <ComposerDemo
            label={t.demo.label}
            groupLabel={t.demo.groupLabel}
            promptPrefix={t.demo.promptPrefix}
            promptEmpty={t.demo.promptEmpty}
            promptSuffix={t.demo.promptSuffix}
            caption={t.demo.caption}
            help={t.demo.help}
            chips={t.demo.chips.map((chip) => ({ ...chip, scene: DEMO_SCENES[chip.key] }))}
          />
        </section>

        <section className="cn-section" aria-labelledby="cn-pain">
          <div className="cn-container">
            <h2 id="cn-pain" className="cn-statement">
              {t.pain.title}
            </h2>
            <dl className="cn-lines">
              {t.pain.items.map(({ title, text }) => (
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
              {t.elements.title}
            </h2>
            <picture className="cn-shot">
              <source media="(max-width: 640px)" srcSet={ELEMENTS_SHOT.mobileSrc} width={960} height={2572} />
              <img src={ELEMENTS_SHOT.src} alt={t.elements.shot.alt} width={1920} height={1302} loading="lazy" />
            </picture>
            <dl className="cn-features-row">
              {t.elements.features.map(({ title, text }) => (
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
                {t.steps.title}
              </h2>
              <div className="cn-actions">
                <Link href={ACTIONS_HREF.primary} className="cn-button cn-button-primary">
                  {t.actions.primary}
                </Link>
              </div>
            </div>
            <ol className="cn-steps">
              {t.steps.items.map((step) => (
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
                {t.cost.title}
              </h2>
              <p className="cn-body">{t.cost.text}</p>
            </div>
            <div className="cn-plans">
              {plans.map((plan) => (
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
            <p className="cn-small cn-plans-note">{t.cost.note}</p>
          </div>
        </section>

        <section className="cn-section" aria-labelledby="cn-trust">
          <div className="cn-container cn-side">
            <h2 id="cn-trust" className="cn-statement">
              {t.trust.title}
            </h2>
            <dl className="cn-stack">
              {t.trust.items.map(({ title, text }) => (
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
              {t.faq.title}
            </h2>
            <div className="cn-faq">
              {t.faq.items.map((item) => (
                <details key={item.question} className="cn-faq-item">
                  <summary>{item.question}</summary>
                  <p className="cn-body">
                    {typeof item.answer === "function"
                      ? item.answer(billing.prices.essencial, billing.prices.completo, billing.manageBody)
                      : item.answer}
                  </p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="cn-closing" aria-labelledby="cn-closing">
          <div className="cn-container">
            <div className="cn-closing-block">
              <h2 id="cn-closing" className="cn-h2">
                {t.closing.title}
              </h2>
              <div>
                <p>{t.closing.text}</p>
                <div className="cn-actions">
                  <Link href={ACTIONS_HREF.primary} className="cn-button cn-button-ink">
                    {t.actions.primary}
                  </Link>
                  <Link href={ACTIONS_HREF.secondary} className="cn-button cn-button-onaccent">
                    {t.actions.secondary}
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
          <img src={BRAND.logoSrc} alt={t.brand.logoAlt} width={120} height={24} />
          <p className="cn-small">{t.footer.text}</p>
          <nav aria-label={t.footer.navLabel} className="cn-footer-nav">
            <Link href={ACTIONS_HREF.secondary} className="cn-link">
              {t.actions.secondary}
            </Link>
            <Link href={ACTIONS_HREF.primary} className="cn-link">
              {t.actions.primary}
            </Link>
            <Link href="/mcp" className="cn-link">
              {t.footer.mcpLink}
            </Link>
          </nav>
        </div>
      </footer>
    </>
  );
}
