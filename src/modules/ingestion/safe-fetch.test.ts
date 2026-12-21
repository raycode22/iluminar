import { describe, expect, it, vi } from "vitest";
import { Agent, Response as UndiciResponse } from "undici";
import {
  createPinnedLookup,
  isPermittedPublicAddress,
  safeFetchFeedWithDependencies,
  type PinnedDestination,
  type SafeFetchDependencies,
} from "@/modules/ingestion/safe-fetch";

function createDependencies(
  resolve: SafeFetchDependencies["resolve"],
  request: SafeFetchDependencies["request"],
  onAgent?: (destination: PinnedDestination) => void,
): SafeFetchDependencies {
  return {
    resolve,
    request,
    createAgent: (destination) => {
      onAgent?.(destination);
      return new Agent({
        connect: {
          lookup: createPinnedLookup(
            destination.hostname,
            destination.address,
            destination.family,
          ),
        },
      });
    },
  };
}

describe("safe feed fetching", () => {
  it("allows only globally routable unicast addresses", () => {
    for (const address of [
      "0.0.0.0",
      "10.1.2.3",
      "100.64.0.1",
      "127.0.0.1",
      "169.254.1.1",
      "172.20.1.1",
      "192.168.1.1",
      "192.0.0.9",
      "192.0.2.1",
      "192.88.99.1",
      "198.18.0.1",
      "198.51.100.1",
      "203.0.113.1",
      "224.0.0.1",
      "240.0.0.1",
      "255.255.255.255",
      "::",
      "::1",
      "::ffff:127.0.0.1",
      "2001:db8::1",
      "fc00::1",
      "fe80::1",
      "ff02::1",
    ]) {
      expect(isPermittedPublicAddress(address), address).toBe(false);
    }

    expect(isPermittedPublicAddress("8.8.8.8")).toBe(true);
    expect(isPermittedPublicAddress("2606:4700:4700::1111")).toBe(true);
  });

  it.each([
    "file:///etc/passwd",
    "http://user:pass@example.com/feed",
    "http://2130706433/feed",
    "http://0x7f000001/feed",
    "http://[::ffff:127.0.0.1]/feed",
    "https://bad host.example/feed",
  ])(
    "rejects unsafe or malformed URL %s before making a request",
    async (url) => {
      const request = vi.fn<SafeFetchDependencies["request"]>();
      const dependencies = createDependencies(
        vi.fn<SafeFetchDependencies["resolve"]>(),
        request,
      );

      const result = await safeFetchFeedWithDependencies(url, {}, dependencies);

      expect(result).toMatchObject({
        ok: false,
        errorCode: "INVALID_FEED_URL",
      });
      expect(request).not.toHaveBeenCalled();
    },
  );

  it("rejects a host if any resolved IPv4 or IPv6 answer is prohibited", async () => {
    const request = vi.fn<SafeFetchDependencies["request"]>();
    const resolve = vi.fn(async () => [
      { address: "8.8.8.8", family: 4 },
      { address: "127.0.0.1", family: 4 },
    ]);

    const result = await safeFetchFeedWithDependencies(
      "https://news.example/feed.xml",
      {},
      createDependencies(resolve, request),
    );

    expect(result).toMatchObject({ ok: false, errorCode: "INVALID_FEED_URL" });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(request).not.toHaveBeenCalled();
  });

  it("pins the connection lookup to the validated address without resolving again", async () => {
    const resolve = vi.fn(async () => [{ address: "8.8.8.8", family: 4 }]);
    const seenDestinations: PinnedDestination[] = [];
    const request = vi.fn(
      async () =>
        new UndiciResponse("<rss/>", {
          status: 200,
          headers: { "content-type": "application/rss+xml" },
        }),
    );
    const result = await safeFetchFeedWithDependencies(
      "https://news.example/feed.xml",
      {},
      createDependencies(resolve, request, (destination) => {
        seenDestinations.push(destination);
      }),
    );

    expect(result).toMatchObject({ ok: true, body: "<rss/>" });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(seenDestinations[0]).toMatchObject({
      hostname: "news.example",
      address: "8.8.8.8",
      family: 4,
    });

    const lookup = createPinnedLookup("news.example", "8.8.8.8", 4);
    const pinnedAddresses = await new Promise<unknown>(
      (resolveLookup, reject) =>
        lookup("news.example", { all: true }, (error, addresses) => {
          if (error) reject(error);
          else resolveLookup(addresses);
        }),
    );
    expect(pinnedAddresses).toEqual([{ address: "8.8.8.8", family: 4 }]);
  });

  it("pins an IPv6 connection to the validated address and family", async () => {
    const destination: PinnedDestination = {
      hostname: "news.example",
      address: "2606:4700:4700::1111",
      family: 6,
    };
    const seenDestinations: PinnedDestination[] = [];
    const request = vi.fn(
      async () =>
        new UndiciResponse("<rss/>", {
          status: 200,
          headers: { "content-type": "application/rss+xml" },
        }),
    );
    const result = await safeFetchFeedWithDependencies(
      "https://news.example/feed.xml",
      {},
      createDependencies(
        vi.fn(async () => [
          { address: destination.address, family: destination.family },
        ]),
        request,
        (value) => seenDestinations.push(value),
      ),
    );

    expect(result).toMatchObject({ ok: true });
    expect(seenDestinations).toEqual([destination]);
    const lookup = createPinnedLookup(
      destination.hostname,
      destination.address,
      destination.family,
    );
    const pinnedAddress = await new Promise<unknown>((resolveLookup, reject) =>
      lookup("news.example", {}, (error, address, family) => {
        if (error) reject(error);
        else resolveLookup({ address, family });
      }),
    );
    expect(pinnedAddress).toEqual({
      address: destination.address,
      family: destination.family,
    });
  });

  it("keeps the validated address pinned if DNS answers change", async () => {
    const answers = [
      [{ address: "8.8.8.8", family: 4 }],
      [{ address: "127.0.0.1", family: 4 }],
    ];
    let answerIndex = 0;
    const resolve = vi.fn(async (hostname: string) => {
      expect(hostname).toBe("news.example");
      return answers[answerIndex++];
    });
    const seenDestinations: PinnedDestination[] = [];
    const request = vi.fn(
      async () =>
        new UndiciResponse("<rss/>", {
          status: 200,
          headers: { "content-type": "application/rss+xml" },
        }),
    );
    const result = await safeFetchFeedWithDependencies(
      "https://news.example/feed.xml",
      {},
      createDependencies(resolve, request, (value) =>
        seenDestinations.push(value),
      ),
    );
    const changedAnswer = await resolve("news.example");

    expect(result).toMatchObject({ ok: true });
    expect(changedAnswer).toEqual([{ address: "127.0.0.1", family: 4 }]);
    expect(resolve).toHaveBeenCalledTimes(2);
    const lookup = createPinnedLookup(
      seenDestinations[0].hostname,
      seenDestinations[0].address,
      seenDestinations[0].family,
    );
    const pinnedAddress = await new Promise<unknown>((resolveLookup, reject) =>
      lookup("news.example", {}, (error, address, family) => {
        if (error) reject(error);
        else resolveLookup({ address, family });
      }),
    );
    expect(pinnedAddress).toEqual({ address: "8.8.8.8", family: 4 });
  });

  it("rejects a redirect to a private destination before connecting", async () => {
    const request = vi.fn(
      async () =>
        new UndiciResponse(null, {
          status: 302,
          headers: { location: "http://127.0.0.1/internal" },
        }),
    );
    const result = await safeFetchFeedWithDependencies(
      "https://news.example/feed.xml",
      {},
      createDependencies(
        vi.fn(async () => [{ address: "8.8.8.8", family: 4 }]),
        request,
      ),
    );

    expect(result).toMatchObject({
      ok: false,
      errorCode: "INVALID_REDIRECT_URL",
    });
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("revalidates and authorizes every public redirect target", async () => {
    const authorizedUrls: string[] = [];
    const request = vi
      .fn<SafeFetchDependencies["request"]>()
      .mockResolvedValueOnce(
        new UndiciResponse(null, {
          status: 302,
          headers: { location: "https://cdn.example/feed.xml" },
        }),
      )
      .mockResolvedValueOnce(
        new UndiciResponse("<rss/>", {
          status: 200,
          headers: { "content-type": "application/rss+xml" },
        }),
      );
    const resolve = vi.fn(async (hostname: string) => [
      {
        address: hostname === "news.example" ? "8.8.8.8" : "1.1.1.1",
        family: 4,
      },
    ]);

    const result = await safeFetchFeedWithDependencies(
      "https://news.example/feed.xml",
      {
        onRequest: async (url) => {
          authorizedUrls.push(url.toString());
        },
      },
      createDependencies(resolve, request),
    );

    expect(result).toMatchObject({ ok: true });
    expect(resolve).toHaveBeenCalledTimes(2);
    expect(authorizedUrls).toEqual([
      "https://news.example/feed.xml",
      "https://cdn.example/feed.xml",
    ]);
    expect(request).toHaveBeenCalledTimes(2);
  });

  it("enforces the redirect limit", async () => {
    const request = vi.fn(
      async () =>
        new UndiciResponse(null, {
          status: 302,
          headers: { location: "/next" },
        }),
    );
    const result = await safeFetchFeedWithDependencies(
      "https://news.example/feed.xml",
      { maxRedirects: 1 },
      createDependencies(
        vi.fn(async () => [{ address: "8.8.8.8", family: 4 }]),
        request,
      ),
    );

    expect(result).toMatchObject({
      ok: false,
      errorCode: "TOO_MANY_REDIRECTS",
    });
    expect(request).toHaveBeenCalledTimes(2);
  });
  it("refuses a denied collection host before resolving or connecting", async () => {
    const resolve = vi.fn<SafeFetchDependencies["resolve"]>();
    const request = vi.fn<SafeFetchDependencies["request"]>();
    const dependencies = createDependencies(resolve, request);

    for (const url of [
      "https://gso.phivolcs.dost.gov.ph/feed.xml",
      "https://data.gso.phivolcs.dost.gov.ph/feed.xml",
      "https://GSO.Phivolcs.DOST.gov.PH./feed.xml",
    ]) {
      const result = await safeFetchFeedWithDependencies(url, {}, dependencies);
      expect(result, url).toMatchObject({
        ok: false,
        status: null,
        errorCode: "HOST_DENIED",
      });
    }
    expect(resolve).not.toHaveBeenCalled();
    expect(request).not.toHaveBeenCalled();
  });

  it("refuses a redirect to a denied collection host", async () => {
    const request = vi.fn(
      async () =>
        new UndiciResponse(null, {
          status: 302,
          headers: {
            location: "https://gso.phivolcs.dost.gov.ph/feed.xml",
          },
        }),
    );
    const resolve = vi.fn(async () => [{ address: "8.8.8.8", family: 4 }]);

    const result = await safeFetchFeedWithDependencies(
      "https://news.example/feed.xml",
      {},
      createDependencies(resolve, request),
    );

    expect(result).toMatchObject({ ok: false, errorCode: "HOST_DENIED" });
    expect(resolve).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("allows a Google News RSS URL while refusing the denied host", async () => {
    const googleNewsUrl =
      "https://news.google.com/rss/search?q=site%3Ainquirer.net&hl=en-PH&gl=PH&ceid=PH:en";
    const request = vi.fn<SafeFetchDependencies["request"]>(
      async () =>
        new UndiciResponse("<rss/>", {
          status: 200,
          headers: { "content-type": "application/rss+xml" },
        }),
    );
    const dependencies = createDependencies(
      vi.fn(async () => [{ address: "8.8.8.8", family: 4 }]),
      request,
    );

    const allowed = await safeFetchFeedWithDependencies(
      googleNewsUrl,
      {},
      dependencies,
    );
    expect(allowed).toMatchObject({ ok: true, body: "<rss/>" });
    expect(request.mock.calls[0][0].toString()).toBe(googleNewsUrl);

    const denied = await safeFetchFeedWithDependencies(
      "https://gso.phivolcs.dost.gov.ph/feed.xml",
      {},
      dependencies,
    );
    expect(denied).toMatchObject({ ok: false, errorCode: "HOST_DENIED" });
  });
});
