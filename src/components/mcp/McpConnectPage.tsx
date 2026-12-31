"use client";

import Link from "next/link";

import { LocaleSwitcher } from "@/components/LocaleSwitcher";
import { useMessages } from "@/i18n/client";
import { mcpMessages } from "@/i18n/messages/app-mcp";

import { CopyButton } from "./CopyButton";
import { McpTabs } from "./McpTabs";
import "./mcp.css";

const BRAND = { logoSrc: "/brand/web/primary-logo.png", href: "/" };
const ACTIONS_HREF = { primary: "/app/signup", secondary: "/app/login" };

/**
 * Página pública /mcp. `serverUrl` é a origem configurada do site + /api/mcp, calculada no servidor;
 * null quando a origem não é confiável neste ambiente.
 */
export function McpConnectPage({ serverUrl }: { serverUrl: string | null }) {
  const t = useMessages(mcpMessages);

  return (
    <>
      <header className="cn-header">
        <div className="cn-container cn-header-row">
          <Link href={BRAND.href} className="cn-brand">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src={BRAND.logoSrc} alt={t.brand.logoAlt} width={160} height={32} />
          </Link>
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

      <main id="conteudo" className="cn-mcp-page">
        <section className="cn-hero" aria-labelledby="cn-mcp-hero-title">
          <div className="cn-mcp-hero-grid">
            <div className="cn-mcp-hero-copy">
              <h1 id="cn-mcp-hero-title">{t.hero.title}</h1>
              <p className="cn-lead">{t.hero.lead}</p>
            </div>

            <section className="cn-mcp-address" aria-labelledby="cn-mcp-address-label">
              <p id="cn-mcp-address-label" className="cn-mcp-label">
                {t.address.label}
              </p>
              {serverUrl ? (
                <>
                  <code className="cn-mcp-code">{serverUrl}</code>
                  <CopyButton
                    text={serverUrl}
                    label={t.address.copy}
                    copiedLabel={t.address.copied}
                    failedLabel={t.address.copyFailed}
                  />
                  <p className="cn-mcp-hint">{t.address.hint}</p>
                </>
              ) : (
                <p className="cn-mcp-unavailable">{t.address.unavailable}</p>
              )}
            </section>
          </div>

          <section className="cn-mcp-req" aria-labelledby="cn-mcp-req-title">
            <h2 id="cn-mcp-req-title" className="cn-h2">
              {t.requirements.title}
            </h2>
            <dl className="cn-mcp-req-items">
              {t.requirements.items.map(({ title, text }) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>
          </section>
        </section>

        <section id="conectar" className="cn-section" aria-labelledby="cn-mcp-connect">
          <div className="cn-container">
            <h2 id="cn-mcp-connect" className="cn-h2">
              {t.tabs.label}
            </h2>
            <McpTabs serverUrl={serverUrl} />
            <p className="cn-mcp-note cn-mcp-changes">{t.changes}</p>
          </div>
        </section>

        <section id="o-que-faz" className="cn-section cn-band" aria-labelledby="cn-mcp-caps">
          <div className="cn-container">
            <h2 id="cn-mcp-caps" className="cn-h2">
              {t.capabilities.title}
            </h2>
            <p className="cn-body">{t.capabilities.text}</p>
            <dl className="cn-mcp-groups">
              {t.capabilities.groups.map(({ title, text }) => (
                <div key={title}>
                  <dt>{title}</dt>
                  <dd>{text}</dd>
                </div>
              ))}
            </dl>

            <div className="cn-mcp-block">
              <h3 id="cn-mcp-prompts" className="cn-h3">
                {t.capabilities.promptsTitle}
              </h3>
              <p className="cn-body">{t.capabilities.promptsText}</p>
              <ul className="cn-mcp-prompts" aria-labelledby="cn-mcp-prompts">
                {t.capabilities.prompts.map((prompt, index) => (
                  <li key={prompt} className="cn-mcp-prompt">
                    <p id={`cn-mcp-prompt-${index}`} className="cn-mcp-prompt-text">
                      {prompt}
                    </p>
                    <CopyButton
                      text={prompt}
                      describedBy={`cn-mcp-prompt-${index}`}
                      label={t.capabilities.copyPrompt}
                      copiedLabel={t.address.copied}
                      failedLabel={t.address.copyFailed}
                      buttonClassName="cn-mcp-prompt-copy"
                    />
                  </li>
                ))}
              </ul>
            </div>
          </div>
        </section>

        <section id="perguntas" className="cn-section" aria-labelledby="cn-mcp-faq">
          <div className="cn-container cn-mcp-faq">
            <h2 id="cn-mcp-faq" className="cn-h2">
              {t.faq.title}
            </h2>
            <div className="cn-faq">
              {t.faq.items.map((item) => (
                <details key={item.question} className="cn-faq-item">
                  <summary>{item.question}</summary>
                  <p className="cn-body">{item.answer}</p>
                </details>
              ))}
            </div>
          </div>
        </section>

        <section className="cn-closing" aria-labelledby="cn-mcp-closing">
          <div className="cn-container">
            <div className="cn-closing-block">
              <h2 id="cn-mcp-closing" className="cn-h2">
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
          </nav>
        </div>
      </footer>
    </>
  );
}
