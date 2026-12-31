"use client";

import { useRef, useState, type KeyboardEvent } from "react";

import { useMessages } from "@/i18n/client";
import { mcpMessages } from "@/i18n/messages/app-mcp";

import { CopyButton, PAGE_COPY_BUTTON_CLASSES, type CopyButtonClassNames } from "./CopyButton";

type ClientId = "claude" | "chatgpt" | "gemini";
const CLIENT_IDS: readonly ClientId[] = ["claude", "chatgpt", "gemini"];

/** Classes das abas e dos painéis. A página pública usa PAGE_CLASSES; o modal do app passa as suas. */
export interface McpClassNames {
  tablist: string;
  tab: string;
  panel: string;
  block: string;
  heading: string;
  steps: string;
  note: string;
  body: string;
  label: string;
  list: string;
  unavailable: string;
  command: string;
  code: string;
  copy: CopyButtonClassNames;
}

export const PAGE_CLASSES: McpClassNames = {
  tablist: "cn-mcp-tabs",
  tab: "cn-mcp-tab",
  panel: "cn-mcp-panel",
  block: "cn-mcp-block",
  heading: "cn-h3",
  steps: "cn-mcp-steps",
  note: "cn-mcp-note",
  body: "cn-body",
  label: "cn-mcp-label",
  list: "cn-mcp-list",
  unavailable: "cn-mcp-unavailable",
  command: "cn-mcp-command",
  code: "cn-mcp-code",
  copy: PAGE_COPY_BUTTON_CLASSES,
};

/**
 * Abas de cliente (padrão WAI-ARIA): uma aba no Tab, setas trocam, Home e End vão às pontas.
 * Só a aba selecionada entra na ordem de tabulação; o painel também fica focável.
 */
export function McpTabs({
  serverUrl,
  classes = PAGE_CLASSES,
}: {
  serverUrl: string | null;
  classes?: McpClassNames;
}) {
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
      <div role="tablist" aria-label={t.tabs.label} className={classes.tablist} onKeyDown={onKeyDown}>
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
            className={classes.tab}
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
        className={classes.panel}
      >
        {selected === "claude" && <ClaudePanel serverUrl={serverUrl} c={classes} />}
        {selected === "chatgpt" && <ChatGptPanel c={classes} />}
        {selected === "gemini" && <GeminiPanel serverUrl={serverUrl} c={classes} />}
      </div>
    </>
  );
}

function ClaudePanel({ serverUrl, c }: { serverUrl: string | null; c: McpClassNames }) {
  const t = useMessages(mcpMessages);
  return (
    <>
      <div className={c.block}>
        <h3 className={c.heading}>{t.claude.title}</h3>
        <ol className={c.steps}>
          {t.claude.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
        <p className={c.note}>{t.claude.plans}</p>
      </div>
      <div className={c.block}>
        <h3 className={c.heading}>{t.claude.codeTitle}</h3>
        <p className={c.body}>{t.claude.codeText}</p>
        <CommandBlock
          c={c}
          command={serverUrl ? `claude mcp add --transport http palette-studio ${serverUrl}` : null}
        />
      </div>
    </>
  );
}

function ChatGptPanel({ c }: { c: McpClassNames }) {
  const t = useMessages(mcpMessages);
  return (
    <div className={c.block}>
      <h3 className={c.heading}>{t.chatgpt.title}</h3>
      <ol className={c.steps}>
        {t.chatgpt.steps.map((step) => (
          <li key={step}>{step}</li>
        ))}
      </ol>
      <p className={c.note}>{t.chatgpt.warning}</p>
    </div>
  );
}

function GeminiPanel({ serverUrl, c }: { serverUrl: string | null; c: McpClassNames }) {
  const t = useMessages(mcpMessages);
  return (
    <>
      <div className={c.block}>
        <h3 className={c.heading}>{t.gemini.title}</h3>
        <p className={c.label}>{t.gemini.restrictionsTitle}</p>
        <ul className={c.list}>
          {t.gemini.restrictions.map((item) => (
            <li key={item}>{item}</li>
          ))}
        </ul>
        <ol className={c.steps}>
          {t.gemini.steps.map((step) => (
            <li key={step}>{step}</li>
          ))}
        </ol>
      </div>
      <div className={c.block}>
        <h3 className={c.heading}>{t.gemini.cliTitle}</h3>
        <p className={c.body}>{t.gemini.cliText}</p>
        <CommandBlock
          c={c}
          command={serverUrl ? `gemini mcp add --transport http palette-studio ${serverUrl}` : null}
        />
      </div>
    </>
  );
}

/** Comando para copiar; sem endereço, mostra que ele não está disponível em vez de um comando incompleto. */
function CommandBlock({ command, c }: { command: string | null; c: McpClassNames }) {
  const t = useMessages(mcpMessages);
  if (!command) return <p className={c.unavailable}>{t.address.unavailable}</p>;
  return (
    <div className={c.command}>
      <pre className={c.code}>
        <code>{command}</code>
      </pre>
      <CopyButton
        text={command}
        label={t.address.copyCommand}
        copiedLabel={t.address.copied}
        failedLabel={t.address.copyFailed}
        classNames={c.copy}
      />
    </div>
  );
}
