"use client";

import React, { useEffect, useState } from "react";
import { Zap, ArrowRight } from "lucide-react";

import { formatUsd } from "@/lib/runware/pricing";

interface PricingRow {
  id: string;
  name: string;
  kind: "image" | "video";
  usd: number;
  unit: string;
}

const UNIT_LABELS: Record<string, string> = {
  image: "imagem",
  durationSecond: "segundo",
  video: "vídeo",
  megapixel: "megapixel",
};

function unitLabel(unit: string): string {
  return UNIT_LABELS[unit] ?? unit;
}

interface HelpPricingViewProps {
  onOpenConfig: () => void;
}

export function HelpPricingView({ onOpenConfig }: HelpPricingViewProps) {
  const [rows, setRows] = useState<PricingRow[]>([]);
  const [state, setState] = useState<"loading" | "ready" | "error">("loading");

  useEffect(() => {
    let cancelled = false;
    async function load() {
      try {
        const response = await fetch("/api/runware/pricing");
        if (!response.ok) throw new Error("pricing unavailable");
        const data = (await response.json()) as { models?: PricingRow[] };
        if (cancelled) return;
        setRows(Array.isArray(data.models) ? data.models : []);
        setState("ready");
      } catch {
        if (!cancelled) setState("error");
      }
    }
    void load();
    return () => {
      cancelled = true;
    };
  }, []);

  return (
    <div className="max-w-4xl mx-auto space-y-10 pb-36">
      {/* Hero Header */}
      <div className="text-center space-y-3">
        <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-[#3ECF8E]/15 text-[#3ECF8E] border border-[#3ECF8E]/30 text-xs font-semibold">
          <Zap size={13} />
          Preço real de fábrica
        </div>
        <h1 className="text-3xl md:text-4xl font-extrabold text-[#FFFFFF] tracking-tight">
          Gere mais, gaste menos.
        </h1>
        <p className="text-sm md:text-base text-[#8F8F8F] max-w-xl mx-auto leading-relaxed">
          Estúdio de imagem e vídeo com IA sem pacotes de créditos. Você conecta sua conta Runware e paga o preço real de cada geração, direto a ela.
        </p>
      </div>

      {/* Real price table (Runware schema, never hardcoded) */}
      <div className="rounded-2xl border border-[#3A3A3A] bg-[#2E2E2E] p-6 shadow-xl">
        <h2 className="text-base font-bold text-white mb-1">Preços reais dos modelos (Runware)</h2>
        <p className="text-xs text-[#8F8F8F] mb-4">
          Valores em dólar lidos da Runware agora. O menor valor de cada modelo; o preço final
          depende da resolução, duração e opções escolhidas.
        </p>

        {state === "loading" && <p className="text-xs text-[#8F8F8F]">Carregando preços…</p>}
        {state === "error" && (
          <p className="text-xs text-red-300">Não foi possível carregar os preços agora.</p>
        )}
        {state === "ready" && rows.length === 0 && (
          <p className="text-xs text-[#8F8F8F]">Nenhum preço disponível no momento.</p>
        )}

        {state === "ready" && rows.length > 0 && (
          <div className="overflow-x-auto">
            <table className="w-full text-left text-xs md:text-sm">
              <thead>
                <tr className="border-b border-[#3A3A3A] text-[#8F8F8F]">
                  <th className="pb-3 font-semibold">Modelo</th>
                  <th className="pb-3 font-semibold">Tipo</th>
                  <th className="pb-3 font-semibold text-[#3ECF8E]">A partir de</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-[#3A3A3A]/60">
                {rows.map((row) => (
                  <tr key={row.id}>
                    <td className="py-3 font-medium text-white">{row.name}</td>
                    <td className="py-3 text-[#8F8F8F]">{row.kind === "video" ? "Vídeo" : "Imagem"}</td>
                    <td className="py-3 font-mono font-bold text-[#3ECF8E]">
                      {formatUsd(row.usd)} / {unitLabel(row.unit)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </div>

      {/* How to Connect Runware */}
      <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
        <div className="rounded-2xl border border-[#3A3A3A] bg-[#242424] p-5 space-y-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#3ECF8E]/15 text-[#3ECF8E] font-bold text-xs">
            1
          </div>
          <h3 className="font-bold text-sm text-white">Crie sua conta na Runware</h3>
          <p className="text-xs text-[#8F8F8F] leading-relaxed">
            Acesse o portal da Runware.ai e crie sua conta para obter sua chave de desenvolvedor.
          </p>
        </div>

        <div className="rounded-2xl border border-[#3A3A3A] bg-[#242424] p-5 space-y-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#3ECF8E]/15 text-[#3ECF8E] font-bold text-xs">
            2
          </div>
          <h3 className="font-bold text-sm text-white">Coloque créditos na sua conta</h3>
          <p className="text-xs text-[#8F8F8F] leading-relaxed">
            Adicione créditos diretamente na sua conta da Runware. Não há mensalidades obrigatórias.
          </p>
        </div>

        <div className="rounded-2xl border border-[#3A3A3A] bg-[#242424] p-5 space-y-2">
          <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#3ECF8E]/15 text-[#3ECF8E] font-bold text-xs">
            3
          </div>
          <h3 className="font-bold text-sm text-white">Conecte a chave no Palette Studio</h3>
          <p className="text-xs text-[#8F8F8F] leading-relaxed">
            Cole sua chave API nas configurações do Palette Studio e comece a gerar à vontade com interface limpa.
          </p>
        </div>
      </div>

      {/* CTA Box */}
      <div className="rounded-2xl border border-[#4A4A4A] bg-gradient-to-r from-[#2E2E2E] to-[#333333] p-6 flex flex-col sm:flex-row items-center justify-between gap-4">
        <div>
          <h3 className="font-bold text-base text-white">Pronto para começar?</h3>
          <p className="text-xs text-[#8F8F8F]">Insira sua chave Runware para desbloquear o estúdio completo.</p>
        </div>

        <button
          onClick={onOpenConfig}
          className="flex items-center gap-2 px-5 py-2.5 rounded-xl font-bold text-xs uppercase tracking-wider fire-button shrink-0"
        >
          <span>Conectar chave Runware</span>
          <ArrowRight size={14} />
        </button>
      </div>
    </div>
  );
}
