/**
 * Connectivity probing for stored AI provider credentials.
 *
 * The Core `testModelConnectivity` implementation is not available in this
 * workspace yet. The tester is injected so the route never fakes success:
 * without a tester the result is `unavailable`, never `available`.
 */
export type ConnectivityStatus = "available" | "unavailable" | "not_configured";

export type ConnectivityResult = {
  status: ConnectivityStatus;
  latencyMs: number | null;
  message: string | null;
};

export type ConnectivityTester = (input: {
  providerKey: string;
  modelIdentifier: string;
  apiKey: string;
  signal: AbortSignal;
}) => Promise<{ ok: boolean; latencyMs?: number; message?: string }>;

/**
 * Core integration point. Replace with a wrapper around
 * `testModelConnectivity` when it lands; keep it null until then.
 */
export const coreConnectivityTester: ConnectivityTester | null = null;

export const CONNECTIVITY_TIMEOUT_MS = 10_000;

export async function testProviderConnectivity(
  input: {
    providerKey: string;
    modelIdentifier: string;
    apiKey: string;
  },
  options: {
    tester?: ConnectivityTester | null;
    timeoutMs?: number;
  } = {},
): Promise<ConnectivityResult> {
  if (!input.apiKey.trim()) {
    return {
      status: "not_configured",
      latencyMs: null,
      message: "No provider credential is configured",
    };
  }
  const tester =
    options.tester === undefined ? coreConnectivityTester : options.tester;
  if (!tester) {
    return {
      status: "unavailable",
      latencyMs: null,
      message: "Provider connectivity testing is not implemented yet",
    };
  }

  const controller = new AbortController();
  const timeoutMs = options.timeoutMs ?? CONNECTIVITY_TIMEOUT_MS;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const timeout = new Promise<never>((_, reject) => {
    timer = setTimeout(() => {
      controller.abort();
      reject(new Error("Provider connectivity test timed out"));
    }, timeoutMs);
  });

  try {
    const result = await Promise.race([
      tester({
        providerKey: input.providerKey,
        modelIdentifier: input.modelIdentifier,
        apiKey: input.apiKey,
        signal: controller.signal,
      }),
      timeout,
    ]);
    if (!result.ok) {
      return {
        status: "unavailable",
        latencyMs: result.latencyMs ?? null,
        message: result.message ?? "The provider did not accept the request",
      };
    }
    return {
      status: "available",
      latencyMs: result.latencyMs ?? null,
      message: null,
    };
  } catch (error) {
    return {
      status: "unavailable",
      latencyMs: null,
      message:
        error instanceof Error
          ? error.message.slice(0, 300)
          : "Provider connectivity test failed",
    };
  } finally {
    if (timer) clearTimeout(timer);
  }
}
