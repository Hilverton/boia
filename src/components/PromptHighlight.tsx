import { useEffect, useRef, type RefObject } from "react";

import { splitMentions } from "@/lib/mentions";

/**
 * Paints the prompt over a textarea whose own text is transparent, so `@handle`s
 * look like tags. It ignores the pointer: caret, selection and menus stay native.
 * Nothing here may change glyph widths, or the caret drifts from the text.
 */
export function PromptHighlight({
  textareaRef,
  text,
  isKnown,
  compact = false,
}: {
  textareaRef: RefObject<HTMLTextAreaElement | null>;
  text: string;
  isKnown: (handle: string) => boolean;
  /** Matches the textarea's own padding: no expand button means no right gutter. */
  compact?: boolean;
}) {
  const layerRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    const textarea = textareaRef.current;
    const layer = layerRef.current;
    if (!textarea || !layer) return;
    const sync = () => {
      // clientWidth leaves the scrollbar out, so lines wrap at the same place.
      layer.style.width = `${textarea.clientWidth}px`;
      layer.style.height = `${textarea.clientHeight}px`;
      layer.scrollTop = textarea.scrollTop;
    };
    sync();
    const observer = new ResizeObserver(sync);
    observer.observe(textarea);
    textarea.addEventListener("scroll", sync);
    return () => {
      observer.disconnect();
      textarea.removeEventListener("scroll", sync);
    };
  }, [textareaRef, text]);

  return (
    <div
      ref={layerRef}
      aria-hidden
      className={`pointer-events-none absolute left-0 top-0 overflow-hidden whitespace-pre-wrap break-words py-1.5 pl-3 ${compact ? "pr-3" : "pr-11"} font-sans text-sm leading-relaxed text-[#EDEDED]`}
    >
      {splitMentions(text, isKnown).map((segment, index) =>
        segment.mention ? (
          <span
            key={index}
            className="rounded-sm bg-[#3ECF8E]/15 text-[#3ECF8E] shadow-[0_0_0_2px_rgba(62,207,142,0.15)] [-webkit-text-stroke:0.4px_currentColor]"
          >
            {segment.text}
          </span>
        ) : (
          segment.text
        ),
      )}
      {/* Keeps the height of a trailing line break. */}
      {"\u200b"}
    </div>
  );
}
