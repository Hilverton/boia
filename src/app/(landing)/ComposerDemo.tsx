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
  chips: DemoChip[];
}

export function ComposerDemo({
  label,
  groupLabel,
  promptPrefix,
  promptEmpty,
  promptSuffix,
  caption,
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
    <section className="cn-demo" aria-label={label}>
      <p className="cn-demo-label">{label}</p>

      <div className="cn-prompt" role="status" aria-atomic="true">
        <span>{promptPrefix}</span>
        {selected.length > 0 ? (
          selected.map((chip) => (
            <span className="cn-token" key={chip.key}>
              {chip.tag}
            </span>
          ))
        ) : (
          <span className="cn-prompt-empty">{promptEmpty}</span>
        )}
        <span>{promptSuffix}</span>
      </div>

      <div className="cn-chips" role="group" aria-label={groupLabel}>
        {chips.map((chip) => {
          const isOn = picked.includes(chip.key);
          return (
            <button
              key={chip.key}
              type="button"
              className="cn-chip"
              aria-pressed={isOn}
              onClick={() => toggle(chip.key)}
            >
              {chip.tag}
            </button>
          );
        })}
      </div>

      <figure className="cn-preview">
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={active.scene} alt={active.alt} width={800} height={450} />
        <figcaption>{caption}</figcaption>
      </figure>
    </section>
  );
}
