"use client";

import { useState } from "react";

export interface DemoChip {
  key: string;
  tag: string;
  scene: string;
  alt: string;
}

interface ComposerDemoProps {
  label: string;
  groupLabel: string;
  promptPrefix: string;
  promptEmpty: string;
  promptSuffix: string;
  caption: string;
  help: string;
  chips: DemoChip[];
}

/** Palco do herói: a arte escolhida domina, e o campo de cor acompanha o fundo dela. */
export function ComposerDemo({
  label,
  groupLabel,
  promptPrefix,
  promptEmpty,
  promptSuffix,
  caption,
  help,
  chips,
}: ComposerDemoProps) {
  const [picked, setPicked] = useState<string[]>([]);

  const selected = picked
    .map((key) => chips.find((chip) => chip.key === key))
    .filter((chip): chip is DemoChip => Boolean(chip));
  const active = selected.at(-1) ?? chips[0];

  function toggle(key: string) {
    setPicked((current) =>
      current.includes(key) ? current.filter((item) => item !== key) : [...current, key],
    );
  }

  return (
    <section className="cn-stage" data-scene={active.key} aria-label={label}>
      <figure className="cn-stage-art">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img key={active.key} src={active.scene} alt={active.alt} width={800} height={450} />
      </figure>

      <div className="cn-console">
        <div className="cn-prompt" role="status" aria-atomic="true">
          <span>{promptPrefix}</span>
          {selected.slice(0, -1).map((chip) => (
            <span className="cn-token" key={chip.key}>
              {chip.tag}
            </span>
          ))}
          {/* O último termo e a pontuação ficam juntos, sem o espaço do flex entre eles. */}
          <span className="cn-prompt-end">
            {selected.length > 0 ? (
              <span className="cn-token" key={active.key}>
                {active.tag}
              </span>
            ) : (
              <span className="cn-prompt-empty">{promptEmpty}</span>
            )}
            {promptSuffix}
          </span>
        </div>

        <div className="cn-chips" role="group" aria-label={groupLabel}>
          {chips.map((chip) => (
            <button
              key={chip.key}
              type="button"
              className="cn-chip"
              aria-pressed={picked.includes(chip.key)}
              onClick={() => toggle(chip.key)}
            >
              {chip.tag}
            </button>
          ))}
        </div>
      </div>

      <p className="cn-stage-note">
        {help} {caption}
      </p>
    </section>
  );
}
