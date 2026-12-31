"use client";

import { useRef, useState, type KeyboardEvent } from "react";

import { useMessages } from "@/i18n/client";
import { mcpMessages } from "@/i18n/messages/app-mcp";

import { CopyButton } from "./CopyButton";

type ClientId = "claude" | "chatgpt" | "gemini";
const CLIENT_IDS: readonly ClientId[] = ["claude", "chatgpt", "gemini"];

/**
 * Abas de cliente (padrão WAI-ARIA): uma aba no Tab, setas trocam, Home e End vão às pontas.
 * Só a aba selecionada entra na ordem de tabulação; o painel também fica focável.
 */
export function McpTabs({ serverUrl }: { serverUrl: string | null }) {
  const t = useMessages(mcpMessages);
  const [selected, setSelected] = useState<ClientId>("claude");
  const tabRefs = useRef<Partial<Record<ClientId, HTMLButtonElement | null>>>({});

  function select(id: ClientId, moveFocus: boolean) {
    setSelected(id);
    if (moveFocus) tabRefs.current[id]?.focus();
  }

  function onKeyDown(event: KeyboardEvent<HTMLDivElement>) {
    const index = CLIENT_IDS.indexOf(selected);
    const last = CLIENT_IDS.length - 1;
    let next: ClientId | undefined;
    if (event.key === "ArrowRight") next = CLIENT_IDS[index === last ? 0 : index + 1];
    else if (event.key === "ArrowLeft") next = CLIENT_IDS[index === 0 ? last : index - 1];
    else if (event.key === "Home") next = CLIENT_IDS[0];
    else if (event.key === "End") next = CLIENT_IDS[last];
    if (!next) return;
    event.preventDefault();
    select(next, true);
  }

  return (
    <>
      <div role="tablist" aria-label={t.tabs.label} className="cn-mcp-tabs" onKeyDown={onKeyDown}>
        {CLIENT_IDS.map((id) => (
          <button
            key={id}
            ref={(element) => {
              tabRefs.current[id] = element;
            }}
            type="button"
            role="tab"
            id={`mcp-tab-${id}`}
            aria-selected={selected === id}
            aria-controls={`mcp-panel-${id}`}
            tabIndex={selected === id ? 0 : -1}
            className="cn-mcp-tab"
            onClick={() => select(id, false)}
          >
            {t.tabs[id]}
          </button>
        ))}
      </div>

      <div
        role="tabpanel"
        id={`mcp-panel-${selected}`}
        aria-labelledby={`mcp-tab-${selected}`}
        tabIndex={0}
        className="cn-mcp-panel"
      >
        {selected === "claude" && <ClaudePanel serverUrl={serverUrl} />}
        {selected === "chatgpt" && <ChatGptPanel />}
        {selected === "gemini" && <GeminiPanel serverUrl={serverUrl} />}
      </div>
    </>
  );
}

function ClaudePanel({ serverUrl }: { serverUrl: string | null }) {
  const t = useMessages(mcpMessages);
  return (
    <>
      <div className="cn-mcp-block">
        <h3 className="cn-h3">{t.claude.title}</h3>
        <ol className="cn-mcp-steps">
          {t.claude.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className="cn-mcp-note">{t.claude.plans}</p>
      </div>
      <div className="cn-mcp-block">
        <h3 className="cn-h3">{t.claude.codeTitle}</h3>
        <p className="cn-body">{t.claude.codeText}</p>
        <CommandBlock
          command={serverUrl ? `claude mcp add --transport http palette-studio ${serverUrl}` : null}
        />
      </div>
    </>
  );
}

function ChatGptPanel() {
  const t = useMessages(mcpMessages);
  return (
    <div className="cn-mcp-block">
      <h3 className="cn-h3">{t.chatgpt.title}</h3>
      <ol className="cn-mcp-steps">
        {t.chatgpt.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className="cn-mcp-note">{t.chatgpt.warning}</p>
    </div>
  );
}

function GeminiPanel({ serverUrl }: { serverUrl: string | null }) {
  const t = useMessages(mcpMessages);
  return (
    <>
      <div className="cn-mcp-block">
        <h3 className="cn-h3">{t.gemini.title}</h3>
        <p className="cn-mcp-label">{t.gemini.restrictionsTitle}</p>
        <ul className="cn-mcp-list">
          {t.gemini.restrictions.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <ol className="cn-mcp-steps">
          {t.gemini.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </div>
      <div className="cn-mcp-block">
        <h3 className="cn-h3">{t.gemini.cliTitle}</h3>
        <p className="cn-body">{t.gemini.cliText}</p>
        <CommandBlock
          command={serverUrl ? `gemini mcp add --transport http palette-studio ${serverUrl}` : null}
        />
      </div>
    </>
  );
}

/** Comando para copiar; sem endereço, mostra que ele não está disponível em vez de um comando incompleto. */
function CommandBlock({ command }: { command: string | null }) {
  const t = useMessages(mcpMessages);
  if (!command) return <p className="cn-mcp-unavailable">{t.address.unavailable}</p>;
  return (
    <div className="cn-mcp-command">
      <pre className="cn-mcp-code">
        <code>{command}</code>
      </pre>
      <CopyButton
        text={command}
        label={t.address.copyCommand}
        copiedLabel={t.address.copied}
        failedLabel={t.address.copyFailed}
      />
    </div>
  );
}
