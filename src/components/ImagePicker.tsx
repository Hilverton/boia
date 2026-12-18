"use client";

// Seletor de imagens compartilhado: escolhe arquivos, comprime no navegador e
// devolve data URLs. Usado pelo modal de skills (capa e materiais de exemplo).

import Image from "next/image";
import { Image as ImageIcon, Plus, Trash2, UploadCloud } from "lucide-react";
import React, { useRef, useState } from "react";

import { shrinkImage } from "@/lib/image-shrink";

const ACCEPTED_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"];

export interface PickedImage {
  /** Data URL nova (ainda não salva) ou URL assinada de um objeto existente. */
  url: string;
  /** Id do material já salvo; vazio para imagens novas. */
  id?: string;
  label?: string;
}

export interface ImagePickerProps {
  images: PickedImage[];
  maxImages: number;
  /** Rótulo do campo de upload, para leitores de tela. */
  emptyLabel?: string;
  /** Rótulo do botão que adiciona uma imagem. */
  addLabel?: string;
  /** Texto alternativo da pré-visualização. */
  alt?: string;
  onChange: (images: PickedImage[]) => void;
  /** Chamado com a mensagem de erro, quando o arquivo não pode ser lido. */
  onError?: (message: string) => void;
  /** Cada imagem mostra um campo de rótulo editável. */
  renderLabel?: (image: PickedImage, index: number) => React.ReactNode;
  /**
   * Esconde a lixeira do canto da miniatura. Use quando o `renderLabel` já
   * oferece remover: a lixeira do canto remove pela posição e faria as outras
   * imagens herdarem o rótulo da removida.
   */
  hideCornerRemove?: boolean;
}

export function ImagePicker({
  images,
  maxImages,
  emptyLabel = "Arraste imagens aqui ou clique para escolher",
  addLabel = "Adicionar imagem",
  alt = "Imagem",
  onChange,
  onError,
  renderLabel,
  hideCornerRemove = false,
}: ImagePickerProps) {
  const [isDragOver, setIsDragOver] = useState(false);
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFiles = (files: FileList | File[]) => {
    const fileArray = Array.from(files);
    const accepted = fileArray.filter((file) => ACCEPTED_IMAGE_TYPES.includes(file.type));
    if (accepted.length < fileArray.length) {
      onError?.("Use imagens PNG, JPEG ou WebP.");
    }
    if (accepted.length === 0) return;

    // Every file is compressed and the list is delivered in a single call: with
    // one call per file the callbacks would overwrite each other and only the
    // last one to finish would survive.
    void Promise.allSettled(accepted.map((file) => shrinkImage(file))).then(
      (results) => {
        const added = results
          .filter(
            (result): result is PromiseFulfilledResult<string> =>
              result.status === "fulfilled",
          )
          .map((result, index) => ({
            id: `img-${Date.now()}-${index}`,
            url: result.value,
          }));
        if (added.length < accepted.length) {
          onError?.("Não foi possível ler essa imagem.");
        }
        if (added.length === 0) return;
        onChange([...images, ...added].slice(0, maxImages));
      },
    );
  };

  const handleDrop = (event: React.DragEvent) => {
    event.preventDefault();
    setIsDragOver(false);
    if (event.dataTransfer.files && event.dataTransfer.files.length > 0) {
      handleFiles(event.dataTransfer.files);
    }
  };

  const removeAt = (index: number) => {
    onChange(images.filter((_, i) => i !== index));
  };

  return (
    <div className="flex flex-col gap-3">
      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*"
        className="hidden"
        onChange={(event) => {
          if (event.target.files) handleFiles(event.target.files);
          // Allows picking the same file again after removing it.
          event.target.value = "";
        }}
      />

      <div
        onDragOver={(event) => {
          event.preventDefault();
          setIsDragOver(true);
        }}
        onDragLeave={() => setIsDragOver(false)}
        onDrop={handleDrop}
        className={`relative flex min-h-40 flex-col items-center justify-center gap-3 rounded-xl p-6 text-center transition-all select-none ${
          isDragOver
            ? "border-2 border-dashed border-[#3ECF8E] bg-[#3ECF8E]/10"
            : "border border-[#3A3A3A]/60 bg-[#141414]"
        }`}
      >
        <div className="flex h-12 w-12 items-center justify-center rounded-2xl bg-[#333333]/80 text-[#8F8F8F]">
          <UploadCloud size={26} className="text-[#8F8F8F]" />
        </div>
        <span className="text-xs font-medium text-[#8F8F8F]">{emptyLabel}</span>
      </div>

      {images.length > 0 && (
        <div className="flex flex-wrap gap-2">
          {images.map((image, index) => (
            <div
              key={image.id ?? `${image.url}-${index}`}
              className="relative h-20 w-20 shrink-0 overflow-hidden rounded-lg border border-[#4A4A4A]"
            >
              <Image src={image.url} alt={alt} fill sizes="80px" className="object-cover" />
              {!hideCornerRemove && (
                <button
                  type="button"
                  onClick={() => removeAt(index)}
                  className="absolute top-1 right-1 flex h-6 w-6 items-center justify-center rounded-md bg-black/70 text-[#8F8F8F] backdrop-blur-md hover:text-rose-400 transition-colors cursor-pointer"
                  title="Remover imagem"
                  aria-label="Remover imagem"
                >
                  <Trash2 size={12} />
                </button>
              )}
              {renderLabel ? (
                <div className="absolute inset-x-0 bottom-0 bg-black/70 p-1 backdrop-blur-md">
                  {renderLabel(image, index)}
                </div>
              ) : null}
            </div>
          ))}
        </div>
      )}

      <button
        type="button"
        onClick={() => fileInputRef.current?.click()}
        disabled={images.length >= maxImages}
        className="flex w-fit items-center gap-2 rounded-xl border border-[#4A4A4A] bg-[#333333] px-3 py-2 text-xs font-semibold text-[#8F8F8F] hover:text-white hover:border-[#3ECF8E]/50 transition-all cursor-pointer disabled:opacity-50 disabled:cursor-not-allowed"
      >
        <Plus size={14} />
        <span>{addLabel}</span>
        <span className="text-[#666666]">
          {images.length}/{maxImages}
        </span>
      </button>

      {images.length > 0 && (
        <p className="flex items-center gap-1.5 text-[11px] text-[#666666]">
          <ImageIcon size={12} />
          As imagens são enviadas ao servidor quando você salva.
        </p>
      )}
    </div>
  );
}
