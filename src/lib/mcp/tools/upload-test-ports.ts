// Portas falsas do envio por link, para os testes: um armazenamento e uma tabela em memória, com o
// registro de cada chamada. Sem rede e sem banco. Os testes usam `calls` para provar que nada foi
// escrito, apagado ou lido quando uma recusa deve acontecer antes de qualquer I/O.

import type { NewUploadInput, UploadRow } from "../../uploads.ts";

import type { UploadPorts } from "./upload-complete.ts";

export const PNG_MAGIC = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a];

/** Bytes com a assinatura PNG no começo e o resto zerado: passam na checagem de tipo de `uploads.ts`. */
export function pngBytes(size: number): Uint8Array {
  const bytes = new Uint8Array(size);
  bytes.set(PNG_MAGIC.slice(0, Math.min(size, PNG_MAGIC.length)));
  return bytes;
}

/** Bytes de texto: não são imagem, vídeo nem áudio. */
export function textBytes(size: number): Uint8Array {
  return new TextEncoder().encode("a".repeat(size));
}

export class FakeUploadPorts implements UploadPorts {
  /** Objetos do armazenamento, pelo caminho dentro do bucket `uploads`. */
  readonly objects = new Map<string, Uint8Array>();
  /** Linhas da tabela `uploads`, pelo id. */
  readonly rows = new Map<string, UploadRow>();
  /** Cada chamada de porta, na ordem, com os argumentos principais. */
  readonly calls: string[] = [];
  /** Erro a lançar por nome de porta (`findUpload`, `headPending`, ...). */
  readonly failures = new Map<string, Error>();
  /** Se definido, a próxima `saveUpload` vê este upload já gravado por outra chamada (corrida). */
  racingRow: UploadRow | null = null;

  private enter(name: string, detail = ""): void {
    this.calls.push(detail ? `${name} ${detail}` : name);
    const failure = this.failures.get(name);
    if (failure) throw failure;
  }

  async findUpload(userId: string, uploadId: string): Promise<UploadRow | null> {
    this.enter("findUpload", uploadId);
    const row = this.rows.get(uploadId);
    return row && row.owner_id === userId ? row : null;
  }

  async saveUpload(userId: string, input: NewUploadInput): Promise<UploadRow> {
    const id = input.id ?? crypto.randomUUID();
    this.enter("saveUpload", id);
    if (this.racingRow) {
      this.rows.set(this.racingRow.id, this.racingRow);
      this.racingRow = null;
    }
    if (this.rows.has(id)) {
      // O mesmo erro que o Storage dá quando o objeto final já existe: `isTicketReuseError` o reconhece.
      throw Object.assign(new Error("The resource already exists"), { statusCode: 409 });
    }
    const row: UploadRow = {
      id,
      owner_id: userId,
      kind: input.kind,
      label: input.label,
      storage_path: `${userId}/${id}.${input.file.ext}`,
      mime_type: input.file.mime,
      size_bytes: input.file.bytes.byteLength,
      duration_seconds: input.durationSeconds,
      created_at: "2026-12-30T00:00:00.000Z",
    };
    this.rows.set(row.id, row);
    return row;
  }

  async signPending(path: string, sizeBytes: number, expiresIn: number): Promise<string> {
    this.enter("signPending", `${path} ${sizeBytes} ${expiresIn}`);
    return `https://storage.test/${path}?size=${sizeBytes}&expires=${expiresIn}`;
  }

  async headPending(path: string): Promise<number | null> {
    this.enter("headPending", path);
    return this.objects.get(path)?.byteLength ?? null;
  }

  async readPending(path: string): Promise<Uint8Array> {
    this.enter("readPending", path);
    const bytes = this.objects.get(path);
    if (!bytes) throw new Error("object not found");
    return bytes;
  }

  async removePending(path: string): Promise<void> {
    this.enter("removePending", path);
    this.objects.delete(path);
  }
}
