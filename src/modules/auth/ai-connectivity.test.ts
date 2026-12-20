import { describe, expect, it } from "vitest";
import {
  testProviderConnectivity,
  type ConnectivityTester,
} from "@/modules/auth/ai-connectivity";

const input = {
  providerKey: "google_ai_studio",
  modelIdentifier: "gemma-4-31b-it",
  apiKey: "provider-secret-value",
};

describe("provider connectivity", () => {
  it("reports not_configured when no key is available", async () => {
    expect(await testProviderConnectivity({ ...input, apiKey: "  " })).toEqual(
      expect.objectContaining({ status: "not_configured" }),
    );
  });

  it("never reports success without an implemented tester", async () => {
    expect(
      await testProviderConnectivity(input, { tester: null }),
    ).toMatchObject({ status: "unavailable" });
  });

  it("reports available only when the tester accepts the request", async () => {
    const tester: ConnectivityTester = async () => ({
      ok: true,
      latencyMs: 12,
    });
    expect(await testProviderConnectivity(input, { tester })).toEqual({
      status: "available",
      latencyMs: 12,
      message: null,
    });
  });

  it("maps provider rejection and thrown failures to unavailable", async () => {
    expect(
      await testProviderConnectivity(input, {
        tester: async () => ({ ok: false, message: "unauthorized" }),
      }),
    ).toMatchObject({ status: "unavailable", message: "unauthorized" });
    expect(
      await testProviderConnectivity(input, {
        tester: async () => {
          throw new Error("socket closed");
        },
      }),
    ).toMatchObject({ status: "unavailable", message: "socket closed" });
  });

  it("bounds a hanging provider call with a timeout", async () => {
    const never: ConnectivityTester = () => new Promise(() => {});
    expect(
      await testProviderConnectivity(input, { tester: never, timeoutMs: 5 }),
    ).toMatchObject({ status: "unavailable" });
  });
});

const subqInput = {
  providerKey: "subq",
  modelIdentifier: "subq-snap-1.3",
  apiKey: "subq-provider-secret",
};

describe("SubQ provider connectivity", () => {
  it("never fabricates success without Core's checker", async () => {
    const result = await testProviderConnectivity(subqInput, {
      loadSubqCore: () => null,
    });
    expect(result).toMatchObject({ status: "unavailable" });
    expect(result.message).toContain("checkSubqConnectivity");
    expect(JSON.stringify(result)).not.toContain(subqInput.apiKey);
  });

  it("uses Core's checker when it is available", async () => {
    expect(
      await testProviderConnectivity(subqInput, {
        subqChecker: async () => ({ ok: true, latencyMs: 9 }),
      }),
    ).toEqual({ status: "available", latencyMs: 9, message: null });
  });

  it("redacts the credential from provider messages", async () => {
    const result = await testProviderConnectivity(subqInput, {
      subqChecker: async () => ({
        ok: false,
        message: `rejected ${subqInput.apiKey}`,
      }),
    });
    expect(result.status).toBe("unavailable");
    expect(result.message).not.toContain(subqInput.apiKey);
    expect(result.message).toContain("[redacted]");
  });

  it("maps thrown SubQ failures to unavailable", async () => {
    expect(
      await testProviderConnectivity(subqInput, {
        subqChecker: async () => {
          throw new Error("connection refused");
        },
      }),
    ).toMatchObject({ status: "unavailable", message: "connection refused" });
  });

  it("never reports unimplemented providers as available", async () => {
    for (const providerKey of ["openai", "anthropic"]) {
      const result = await testProviderConnectivity(
        { ...input, providerKey },
        { tester: async () => ({ ok: true }) },
      );
      expect(result.status, providerKey).toBe("unavailable");
    }
  });
});
