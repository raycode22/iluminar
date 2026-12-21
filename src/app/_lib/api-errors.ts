export type ApiFailure = {
  status: number;
  code: string | null;
  message: string | null;
};

/**
 * Reads the shared `{ error: { code, message } }` envelope without assuming a
 * JSON body. Messages are bounded before they reach the interface.
 */
export async function readApiFailure(response: Response): Promise<ApiFailure> {
  let code: string | null = null;
  let message: string | null = null;
  try {
    const payload: unknown = await response.json();
    if (typeof payload === "object" && payload !== null) {
      const error = (payload as { error?: unknown }).error;
      if (typeof error === "object" && error !== null) {
        const record = error as Record<string, unknown>;
        if (typeof record.code === "string") code = record.code.slice(0, 80);
        if (typeof record.message === "string") {
          message = record.message.slice(0, 300);
        }
      }
    }
  } catch {
    // A non-JSON error body is treated as opaque.
  }
  return { status: response.status, code, message };
}

/** Routes that exist in the contract but not in every deployment. */
export function isUnavailableFailure(failure: ApiFailure): boolean {
  return (
    failure.status === 404 || failure.status === 405 || failure.status === 501
  );
}
