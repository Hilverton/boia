"use client";

import React, { useEffect, useState } from "react";
import { Key, CheckCircle, ExternalLink, ShieldAlert, X } from "lucide-react";
import { formatUsd } from "@/lib/runware/pricing";

interface RunwareConfigModalProps {
  isOpen: boolean;
  onClose: () => void;
  balance: number | null;
  balanceState: "loading" | "ready" | "no-key" | "invalid" | "unauthenticated" | "error";
  onChanged: () => void;
}

export function RunwareConfigModal({
  isOpen,
  onClose,
  balance,
  balanceState,
  onChanged,
}: RunwareConfigModalProps) {
  const [tempKey, setTempKey] = useState("");
  const [saved, setSaved] = useState(false);
  const [connected, setConnected] = useState(false);
  const [keyHint, setKeyHint] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [removing, setRemoving] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!isOpen) return;
    let cancelled = false;

    async function loadCredential() {
      // Drop the plain-text key older versions kept in this browser.
      try {
        localStorage.removeItem("boia_runware_key");
      } catch {
        // Storage unavailable: nothing to clean.
      }
      try {
        const response = await fetch("/api/runware/credential", {
          cache: "no-store",
        });
        if (!response.ok || cancelled) return;
        const data = (await response.json()) as {
          connected?: unknown;
          keyHint?: unknown;
        };
        if (cancelled) return;
        setConnected(data.connected === true);
        setKeyHint(typeof data.keyHint === "string" ? data.keyHint : null);
      } catch {
        // Sem resposta: mantém o estado atual sem expor nada.
      }
    }

    void loadCredential();
    return () => {
      cancelled = true;
    };
  }, [isOpen]);

  const balanceLabel =
    balanceState === "ready" && balance !== null
      ? `${formatUsd(balance)} USD`
      : balanceState === "loading"
        ? "Carregando…"
        : balanceState === "no-key" || balanceState === "invalid"
          ? "Nenhuma chave válida salva"
          : "Indisponível";

  if (!isOpen) return null;

  const handleSave = async () => {
    if (saving) return;
    setSaving(true);
    setError(null);
    try {
      const response = await fetch("/api/runware/credential", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ key: tempKey }),
      });
      if (!response.ok) {
        setError(
          response.status === 400
            ? "Chave inválida."
            : response.status === 422
            ? "Chave Runware inválida."
            : response.status === 502
              ? "Runware indisponível no momento."
              : "Não foi possível salvar a chave.",
        );
        return;
      }
      const data = (await response.json()) as { keyHint?: unknown };
      setConnected(true);
      setKeyHint(typeof data.keyHint === "string" ? data.keyHint : null);
      setTempKey("");
      setSaved(true);
      onChanged();
      setTimeout(() => {
        setSaved(false);
        onClose();
      }, 800);
    } catch {
      setError("Não foi possível salvar a chave.");
    } finally {
      setSaving(false);
    }
  };

  const handleRemove = async () => {
    if (removing) return;
    setRemoving(true);
    setError(null);
    try {
      const response = await fetch("/api/runware/credential", {
        method: "DELETE",
      });
      if (!response.ok) {
        setError("Não foi possível remover a chave.");
        return;
      }
      setConnected(false);
      setKeyHint(null);
      setTempKey("");
      onChanged();
    } catch {
      setError("Não foi possível remover a chave.");
    } finally {
      setRemoving(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center p-4 bg-black/80 backdrop-blur-sm animate-in fade-in duration-200">
      <div className="relative w-full max-w-md rounded-2xl border border-[#4A4A4A] bg-[#2E2E2E] p-6 shadow-2xl shadow-black/80 text-[#EDEDED]">
        <button
          onClick={onClose}
          className="absolute right-4 top-4 rounded-lg p-1 text-[#8F8F8F] hover:bg-[#333333] hover:text-white transition-colors"
        >
          <X size={18} />
        </button>

        <div className="flex items-center gap-3 mb-4">
          <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-[#3ECF8E]/15 text-[#3ECF8E] border border-[#3ECF8E]/30">
            <Key size={20} />
          </div>
          <div>
            <h2 className="text-lg font-bold text-white">Chave de API Runware</h2>
            <p className="text-xs text-[#8F8F8F]">Pague apenas o preço real de custo de cada IA</p>
          </div>
        </div>

        <div className="space-y-4">
          <div className="rounded-xl border border-[#3A3A3A] bg-[#1C1C1C] p-3 text-xs leading-relaxed text-[#8F8F8F]">
            <p>
              O <strong className="text-white">Palette Studio</strong> não cobra margem ou pacotes de crédito. Todas as gerações ocorrem diretamente através da sua conta na <strong className="text-[#3ECF8E]">Runware</strong>.
            </p>
          </div>

          {keyHint !== null && (
            <div className="flex items-center justify-between rounded-xl border border-[#3A3A3A] bg-[#333333]/50 px-4 py-2.5">
              <span className="text-xs text-[#8F8F8F]">{connected ? "Chave salva" : "Chave salva (inválida)"}: ••••{keyHint}</span>
              <button
                type="button"
                onClick={handleRemove}
                disabled={removing}
                className="text-xs font-semibold text-[#3ECF8E] hover:underline transition-colors disabled:opacity-60 disabled:cursor-not-allowed cursor-pointer"
              >
                Remover chave
              </button>
            </div>
          )}

          <div>
            <label className="block text-xs font-semibold text-[#8F8F8F] mb-1.5">
              Sua Chave de API (Runware API Key)
            </label>
            <input
              type="password"
              value={tempKey}
              onChange={(e) => setTempKey(e.target.value)}
              placeholder="Ex: rw_live_..."
              autoComplete="off"
              spellCheck={false}
              suppressHydrationWarning
              data-dashlane-ignore="true"
              data-form-type="other"
              className="w-full h-11 px-3.5 rounded-xl border border-[#4A4A4A] bg-[#333333] text-sm text-white placeholder-[#666666] focus:outline-none focus:border-[#3ECF8E] focus:ring-1 focus:ring-[#3ECF8E] transition-all font-mono"
            />
          </div>

          {/* Saldo real da conta Runware */}
          <div className="flex items-center justify-between rounded-xl border border-[#3A3A3A] bg-[#333333]/50 px-4 py-2.5">
            <span className="text-xs text-[#8F8F8F]">Saldo estimado na Runware</span>
            <span className="font-mono text-sm font-bold text-[#3ECF8E]">
              {balanceLabel}
            </span>
          </div>

          {error && (
            <p className="flex items-center gap-1.5 text-xs text-[#3ECF8E]">
              <ShieldAlert size={13} />
              <span>{error}</span>
            </p>
          )}

          <div className="flex items-center justify-between pt-2">
            <a
              href="https://runware.ai/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs text-[#8F8F8F] hover:text-[#3ECF8E] transition-colors"
            >
              <span>Pegar chave na Runware</span>
              <ExternalLink size={12} />
            </a>

            <button
              onClick={handleSave}
              disabled={saving || tempKey.trim().length < 8}
              className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-semibold text-sm fire-button disabled:opacity-60 disabled:cursor-not-allowed"
            >
              {saved ? (
                <>
                  <CheckCircle size={16} />
                  <span>Salvo!</span>
                </>
              ) : saving ? (
                <span>Salvando…</span>
              ) : (
                <span>Salvar chave</span>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
}
