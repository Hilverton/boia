"use client";

import { useState } from "react";

/** Classes de cada parte do botão de copiar. A página pública usa as padrão; o modal do app passa as suas. */
export interface CopyButtonClassNames {
  wrapper: string;
  button: string;
  status: string;
}

export const PAGE_COPY_BUTTON_CLASSES: CopyButtonClassNames = {
  wrapper: "cn-mcp-copy",
  button: "cn-button cn-button-secondary cn-mcp-copy-button",
  status: "cn-mcp-status",
};

interface CopyButtonProps {
  /** Texto que vai para a área de transferência. */
  text: string;
  label: string;
  copiedLabel: string;
  failedLabel: string;
  describedBy?: string;
  classNames?: CopyButtonClassNames;
  /** Classe extra do botão (ex.: o botão de cada prompt da página pública). */
  buttonClassName?: string;
}

/**
 * Botão de copiar. O resultado sai numa região `role="status"` que já existe antes do clique,
 * para que leitores de tela anunciem "Copiado." ou a falha sem o foco sair do botão.
 */
export function CopyButton({
  text,
  label,
  copiedLabel,
  failedLabel,
  describedBy,
  classNames = PAGE_COPY_BUTTON_CLASSES,
  buttonClassName,
}: CopyButtonProps) {
  const [status, setStatus] = useState<"idle" | "copied" | "failed">("idle");

  async function copy() {
    try {
      await navigator.clipboard.writeText(text);
      setStatus("copied");
    } catch {
      setStatus("failed");
    }
  }

  return (
    <span className={classNames.wrapper}>
      <button
        type="button"
        className={buttonClassName ?? classNames.button}
        onClick={copy}
        aria-describedby={describedBy}
      >
        {label}
      </button>
      <span role="status" aria-live="polite" className={classNames.status}>
        {status === "copied" ? copiedLabel : status === "failed" ? failedLabel : ""}
      </span>
    </span>
  );
}
