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
