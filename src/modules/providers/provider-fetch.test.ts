import { describe, expect, it } from "vitest";
import { OutboundHostDeniedError } from "@/modules/ingestion/outbound-host-policy";
import {
  createProviderFetch,
  defaultProviderFetch,
} from "@/modules/providers/provider-fetch";

const deniedUrl = new URL("https://gso.phivolcs.dost.gov.ph/feed.xml");
const init = {
  headers: {},
  signal: AbortSignal.timeout(1_000),
};

describe("provider fetch host policy", () => {
  it("refuses a denied collection host before any request", async () => {
    await expect(defaultProviderFetch(deniedUrl, init)).rejects.toMatchObject({
      name: "OutboundHostDeniedError",
      code: "HOST_DENIED",
      hostname: "gso.phivolcs.dost.gov.ph",
    });
    await expect(defaultProviderFetch(deniedUrl, init)).rejects.toBeInstanceOf(
      OutboundHostDeniedError,
    );
  });

  it("refuses a denied host even when a provider allowlist is checked", async () => {
    const providerFetch = createProviderFetch("newsapi_org");
    await expect(providerFetch(deniedUrl, init)).rejects.toMatchObject({
      code: "HOST_DENIED",
    });
  });

  it("still rejects non-HTTPS and non-allowlisted provider hosts", async () => {
    await expect(
      defaultProviderFetch(
        new URL("http://gso.phivolcs.dost.gov.ph/feed.xml"),
        init,
      ),
    ).rejects.toThrow("Provider requests must use HTTPS");
    await expect(
      createProviderFetch("newsapi_org")(
        new URL("https://example.com/feed.xml"),
        init,
      ),
    ).rejects.toThrow("Provider request host is not allowlisted");
  });
});
