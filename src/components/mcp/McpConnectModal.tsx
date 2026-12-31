"use client";

import { useState } from "react";
import { X } from "lucide-react";

import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogPrimitive,
  DialogTitle,
} from "@/components/ui/dialog";
import { useMessages } from "@/i18n/client";
import { mcpMessages } from "@/i18n/messages/app-mcp";
import { sidebarMessages } from "@/i18n/messages/app-sidebar";

import { CopyButton, type CopyButtonClassNames } from "./CopyButton";
import { McpTabs, type McpClassNames } from "./McpTabs";

// Classes do modal do app: Tailwind e a paleta do estúdio. Nada da página pública (cn-*).
const COPY_CLASSES: CopyButtonClassNames = {
  wrapper: "inline-flex items-center gap-2",
  button:
    "cursor-pointer shrink-0 rounded-lg border border-[#4A4A4A] bg-[#333333] px-3 py-1.5 text-xs font-semibold text-[#EDEDED] transition-colors hover:bg-[#3A3A3A] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3ECF8E]",
  status: "text-xs text-[#B5B5B5]",
};

const APP_CLASSES: McpClassNames = {
  tablist: "flex gap-1 rounded-xl border border-[#3A3A3A] bg-[#1C1C1C] p-1",
  tab: "cursor-pointer flex-1 rounded-lg px-3 py-1.5 text-xs font-semibold text-[#8F8F8F] transition-colors hover:text-[#EDEDED] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3ECF8E] aria-selected:bg-[#333333] aria-selected:text-white",
  panel: "mt-4 space-y-5 rounded-xl focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3ECF8E]",
  block: "space-y-2",
  heading: "text-sm font-bold text-white",
  steps: "list-decimal space-y-1.5 pl-5 text-xs leading-relaxed text-[#B5B5B5] marker:text-[#8F8F8F]",
  note: "text-xs leading-relaxed text-[#8F8F8F]",
  body: "text-xs leading-relaxed text-[#B5B5B5]",
  label: "text-xs font-semibold text-[#8F8F8F]",
  list: "list-disc space-y-1 pl-5 text-xs leading-relaxed text-[#B5B5B5]",
  unavailable: "text-xs text-[#8F8F8F]",
  command: "flex flex-col items-start gap-2 rounded-xl border border-[#3A3A3A] bg-[#1C1C1C] p-3",
  code: "m-0 block min-w-0 whitespace-pre-wrap break-all font-mono text-xs text-[#EDEDED]",
  copy: COPY_CLASSES,
};

/**
 * Modal "Conectar IA (MCP)" dentro do app. Mesmo conteúdo da página pública /mcp (textos e abas
 * vêm de app-mcp.ts), com as classes do app. O conteúdo só monta quando o modal abre, então o
 * endereço (origem do navegador + /api/mcp) nunca entra na renderização do servidor.
 */
export function McpConnectModal({
  open,
  onOpenChange,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  const t = useMessages(mcpMessages);
  const tSidebar = useMessages(sidebarMessages);

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent aria-describedby="mcp-modal-description" className="max-w-xl gap-5">
        <div className="flex items-start justify-between gap-4 border-b border-[#3A3A3A] pb-4">
          <div className="min-w-0">
            <DialogTitle>{tSidebar.connectMcp}</DialogTitle>
            <DialogDescription id="mcp-modal-description" className="mt-1">
              {t.hero.lead}
            </DialogDescription>
          </div>
          <DialogPrimitive.Close
            aria-label={t.app.close}
            className="flex h-8 w-8 shrink-0 cursor-pointer items-center justify-center rounded-lg text-[#8F8F8F] transition-colors hover:bg-[#333333] hover:text-[#EDEDED] focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#3ECF8E]"
          >
            <X size={18} />
          </DialogPrimitive.Close>
        </div>

        <McpModalBody />
      </DialogContent>
    </Dialog>
  );
}

function McpModalBody() {
  const t = useMessages(mcpMessages);
  // Só roda com o modal aberto, no navegador: o endereço é a origem atual do app.
  const [serverUrl] = useState(() => `${window.location.origin}/api/mcp`);

  return (
    <>
      <p className="text-xs leading-relaxed text-[#B5B5B5]">{t.app.requirements}</p>

      <section
        aria-labelledby="mcp-modal-address-label"
        className="space-y-2 rounded-xl border border-[#3A3A3A] bg-[#1C1C1C] p-4"
      >
        <p id="mcp-modal-address-label" className="text-xs font-semibold text-[#8F8F8F]">
          {t.address.label}
        </p>
        <code className="block break-all font-mono text-sm text-[#EDEDED]">{serverUrl}</code>
        <CopyButton
          text={serverUrl}
          label={t.address.copy}
          copiedLabel={t.address.copied}
          failedLabel={t.address.copyFailed}
          classNames={COPY_CLASSES}
        />
        <p className="text-xs leading-relaxed text-[#8F8F8F]">{t.address.hint}</p>
      </section>

      <div className="space-y-3">
        <McpTabs serverUrl={serverUrl} classes={APP_CLASSES} />
        <p className="text-xs leading-relaxed text-[#8F8F8F]">{t.changes}</p>
      </div>

      <section aria-labelledby="mcp-modal-prompts" className="space-y-2">
        <h3 id="mcp-modal-prompts" className="text-sm font-bold text-white">
          {t.capabilities.promptsTitle}
        </h3>
        <p className="text-xs leading-relaxed text-[#8F8F8F]">{t.capabilities.promptsText}</p>
        <ul className="space-y-2">
          {t.capabilities.prompts.map((prompt, index) => (
            <li
              key={prompt}
              className="flex flex-col items-start gap-2 rounded-xl border border-[#3A3A3A] bg-[#1C1C1C] p-3"
            >
              <p id={`mcp-modal-prompt-${index}`} className="text-xs leading-relaxed text-[#EDEDED]">
                {prompt}
              </p>
              <CopyButton
                text={prompt}
                describedBy={`mcp-modal-prompt-${index}`}
                label={t.capabilities.copyPrompt}
                copiedLabel={t.address.copied}
                failedLabel={t.address.copyFailed}
                classNames={COPY_CLASSES}
              />
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}
