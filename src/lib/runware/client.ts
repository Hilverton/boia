import "server-only";

const RUNWARE_URL = "https://api.runware.ai/v1";
const FETCH_TIMEOUT_MS = 15_000;

/** Upstream failure. `status` 401 means the API key was rejected (403 is kept as is). */
export class RunwareApiError extends Error {
  readonly status: number;
  readonly code?: string;

  constructor(status: number, code?: string) {
    super(code ? `Runware request failed (${status}, ${code}).` : `Runware request failed (${status}).`);
    this.name = "RunwareApiError";
    this.status = status;
    this.code = code;
  }
}

/** Sends a batch of tasks to the Runware REST API and returns `data[]`. */
export async function runwareFetch(
  apiKey: string,
  tasks: unknown[],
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
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
  } catch {
    // Network error or timeout: no HTTP status to report.
    throw new RunwareApiError(502);
  }

  if (!response.ok) {
    throw new RunwareApiError(response.status);
  }

  let payload: unknown;
  try {
    payload = await response.json();
  } catch {
    throw new RunwareApiError(502);
  }

  const body = (payload ?? {}) as { data?: unknown; errors?: unknown };
  if (Array.isArray(body.errors) && body.errors.length > 0) {
    const first = body.errors[0] as { code?: unknown } | null;
    const code =
      first && typeof first === "object" && typeof first.code === "string"
        ? first.code
        : undefined;
    throw new RunwareApiError(502, code);
  }

  return Array.isArray(body.data) ? body.data : [];
}
