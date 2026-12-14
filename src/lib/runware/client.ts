import "server-only";

const RUNWARE_URL = "https://api.runware.ai/v1";
const FETCH_TIMEOUT_MS = 15_000;

/** Upstream failure. `status` 401 means the API key was rejected (403 is kept as is). */
export class RunwareApiError extends Error {
  readonly status: number;
  readonly code?: string;
  /** Short, text-only message from `errors[0].message`, capped at 300 chars. */
  readonly detail?: string;

  constructor(status: number, code?: string, detail?: string) {
    super(code ? `Runware request failed (${status}, ${code}).` : `Runware request failed (${status}).`);
    this.name = "RunwareApiError";
    this.status = status;
    this.code = code;
    this.detail = detail;
  }
}

/** Best-effort text of `errors[0].message` from a non-2xx body; never throws. */
async function readErrorDetail(response: Response): Promise<string | undefined> {
  try {
    const body = (await response.json()) as { errors?: unknown } | null;
    const first = Array.isArray(body?.errors) ? (body.errors[0] as { message?: unknown } | null) : null;
    return first && typeof first.message === "string" ? first.message.slice(0, 300) : undefined;
  } catch {
    return undefined;
  }
}

/** Sends a batch of tasks to the Runware REST API and returns `data[]`. */
export async function runwareFetch(
  apiKey: string,
  tasks: unknown[],
  timeoutMs: number = FETCH_TIMEOUT_MS,
): Promise<unknown[]> {
  let response: Response;
  try {
    response = await fetch(RUNWARE_URL, {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(tasks),
      cache: "no-store",
      signal: AbortSignal.timeout(timeoutMs),
    });
  } catch (error) {
    // A fired AbortSignal.timeout surfaces as a TimeoutError: report it as a gateway timeout.
    if (error instanceof Error && error.name === "TimeoutError") {
      throw new RunwareApiError(504);
    }
    throw new RunwareApiError(502);
  }

  if (!response.ok) {
    const detail = response.status === 401 ? undefined : await readErrorDetail(response);
    throw new RunwareApiError(response.status, undefined, detail);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new RunwareApiError(502);
  }

  const body = (payload ?? {}) as { data?: unknown; errors?: unknown };
  if (Array.isArray(body.errors) && body.errors.length > 0) {
    const first = body.errors[0] as { code?: unknown; message?: unknown } | null;
    const code =
      first && typeof first === "object" && typeof first.code === "string"
        ? first.code
        : undefined;
    const message =
      first && typeof first === "object" && typeof first.message === "string"
        ? first.message
        : undefined;
    throw new RunwareApiError(502, code, message?.slice(0, 300));
  }

  return Array.isArray(body.data) ? body.data : [];
}
