"use client";

import React from "react";
import {
  ArrowRight,
  AtSign,
  ChevronDown,
  ExternalLink,
  Lock,
  Paperclip,
  Sparkles,
  Star,
  Zap,
} from "lucide-react";

const STEPS = [
  {
    title: "Crie sua conta na Runware",
    text: "Cadastre-se em runware.ai e gere uma chave de API.",
  },
  {
    title: "Coloque créditos na Runware",
    text: "O saldo fica na sua conta Runware. O Palette Studio não vende créditos nem cobra mensalidade.",
  },
  {
    title: "Conecte a chave",
    text: "Cole a chave no Palette Studio. Ela é validada na hora e o saldo aparece na mesma janela.",
  },
];

const FEATURES = [
  {
    icon: Paperclip,
    title: "Uploads",
    text: "Anexe imagens, vídeos ou áudio MP3 como referência, ou cole imagens com Ctrl+V. O que é aceito varia por modelo.",
  },
  {
    icon: AtSign,
    title: "Elementos",
    text: "Cadastre personagens, locais e objetos e cite-os no prompt com @ para manter a consistência.",
  },
  {
    icon: Sparkles,
    title: "Skills",
    text: "Receitas prontas que aplicam prompt, modo e materiais de uma vez.",
  },
  {
    icon: Star,
    title: "Favoritos",
    text: "Marque a estrela de uma geração para encontrá-la depois em Meus Favoritos.",
  },
];

const FAQ = [
  {
    question: "Quanto custa usar o Palette Studio?",
    answer:
      "Você paga o preço de cada geração à Runware, direto da sua conta, sem margem por cima.",
  },
  {
    question: "Onde minha chave fica guardada?",
    answer:
      "No servidor, em um cofre criptografado. A tela mostra só os 4 últimos caracteres, e você pode remover a chave quando quiser.",
  },
  {
    question: "A chave não foi aceita. O que fazer?",
    answer:
      "Confira se copiou a chave inteira, sem espaços, e se ela continua ativa na Runware. Se a mensagem disser que a Runware está indisponível, tente de novo mais tarde.",
  },
];

interface HelpPricingViewProps {
  onOpenConfig: () => void;
}

export function HelpPricingView({ onOpenConfig }: HelpPricingViewProps) {
  return (
    <div className="max-w-4xl mx-auto space-y-12 pb-36">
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

      {/* How to Connect Runware */}
      <section aria-labelledby="help-start" className="space-y-4">
        <h2 id="help-start" className="text-base font-bold text-white">
          Comece em 3 passos
        </h2>
        <ol className="grid grid-cols-1 md:grid-cols-3 gap-4">
          {STEPS.map((step, index) => (
            <li
              key={step.title}
              className="rounded-2xl border border-[#3A3A3A] bg-[#242424] p-5 space-y-2"
            >
              <div className="flex h-8 w-8 items-center justify-center rounded-xl bg-[#3ECF8E]/15 text-[#3ECF8E] font-bold text-xs">
                {index + 1}
              </div>
              <h3 className="font-bold text-sm text-white">{step.title}</h3>
              <p className="text-xs text-[#8F8F8F] leading-relaxed">{step.text}</p>
            </li>
          ))}
        </ol>
      </section>

      {/* Providers: WaveSpeed is announced only, nothing to click yet */}
      <section aria-labelledby="help-providers" className="space-y-4">
        <h2 id="help-providers" className="text-base font-bold text-white">
          Provedores
        </h2>
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="rounded-2xl border border-[#3ECF8E]/30 bg-[#242424] p-5 space-y-2">
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-bold text-sm text-white">Runware</h3>
              <span className="rounded-full bg-[#3ECF8E]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#3ECF8E]">
                Disponível
              </span>
            </div>
            <p className="text-xs text-[#8F8F8F] leading-relaxed">
              Modelos de imagem e vídeo, cobrados direto na sua conta.
            </p>
            <a
              href="https://runware.ai/"
              target="_blank"
              rel="noreferrer"
              className="inline-flex items-center gap-1.5 text-xs font-semibold text-[#3ECF8E] hover:underline"
            >
              Abrir runware.ai
              <ExternalLink size={12} />
            </a>
          </div>

          <div
            aria-disabled="true"
            className="rounded-2xl border border-dashed border-[#4A4A4A] bg-[#242424]/50 p-5 space-y-2 cursor-not-allowed select-none"
          >
            <div className="flex items-center justify-between gap-3">
              <h3 className="font-bold text-sm text-[#8F8F8F]">Em breve: WaveSpeed</h3>
              <Lock size={14} className="text-[#666666]" aria-hidden="true" />
            </div>
            <p className="text-xs text-[#666666] leading-relaxed">Ainda não disponível.</p>
          </div>
        </div>
      </section>

      {/* Studio features */}
      <section aria-labelledby="help-features" className="space-y-4">
        <h2 id="help-features" className="text-base font-bold text-white">
          O que dá para fazer no estúdio
        </h2>
        <ul className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          {FEATURES.map(({ icon: Icon, title, text }) => (
            <li
              key={title}
              className="flex gap-3 rounded-2xl border border-[#3A3A3A] bg-[#242424] p-5"
            >
              <Icon size={18} className="shrink-0 text-[#3ECF8E]" aria-hidden="true" />
              <div className="space-y-1">
                <h3 className="font-bold text-sm text-white">{title}</h3>
                <p className="text-xs text-[#8F8F8F] leading-relaxed">{text}</p>
              </div>
            </li>
          ))}
        </ul>
      </section>

      {/* FAQ */}
      <section aria-labelledby="help-faq" className="space-y-3">
        <h2 id="help-faq" className="text-base font-bold text-white">
          Perguntas frequentes
        </h2>
        {FAQ.map((item) => (
          <details
            key={item.question}
            className="group rounded-xl border border-[#3A3A3A] bg-[#242424]"
          >
            <summary className="flex cursor-pointer list-none items-center justify-between gap-3 p-4 text-sm font-semibold text-white [&::-webkit-details-marker]:hidden">
              {item.question}
              <ChevronDown
                size={16}
                className="shrink-0 text-[#8F8F8F] transition-transform group-open:rotate-180"
                aria-hidden="true"
              />
            </summary>
            <p className="px-4 pb-4 text-xs text-[#8F8F8F] leading-relaxed">{item.answer}</p>
          </details>
        ))}
      </section>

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
