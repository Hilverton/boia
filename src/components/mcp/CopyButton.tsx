"use client";

import { useState } from "react";

interface CopyButtonProps {
  /** Texto que vai para a área de transferência. */
  text: string;
  label: string;
  copiedLabel: string;
  failedLabel: string;
  className?: string;
  buttonClassName?: string;
  describedBy?: string;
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
  className,
  buttonClassName = "cn-button cn-button-secondary cn-mcp-copy-button",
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
    <span className={className ? `cn-mcp-copy ${className}` : "cn-mcp-copy"}>
      <button
        type="button"
        className={buttonClassName}
        onClick={copy}
        aria-describedby={describedBy}
      >
        {label}
      </button>
      <span role="status" aria-live="polite" className="cn-mcp-status">
        {status === "copied" ? copiedLabel : status === "failed" ? failedLabel : ""}
      </span>
    </span>
  );
}
