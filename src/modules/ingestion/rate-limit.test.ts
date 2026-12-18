import { describe, expect, it } from "vitest";
import {
  getIngestionWindow,
  isIngestionRateExceeded,
} from "@/modules/ingestion/rate-limit";
import { getRetryDelayMs } from "@/modules/ingestion/retry";
import { createIngestionScheduleContract } from "@/modules/ingestion/schedule";

describe("persistent ingestion rate-limit helpers", () => {
  it("creates stable hourly windows", () => {
    expect(
      getIngestionWindow(new Date("2025-12-15T10:45:00Z"), 3600).toISOString(),
    ).toBe("2025-12-15T10:00:00.000Z");
  });

  it("rejects a window at or above the limit", () => {
    expect(
      isIngestionRateExceeded(
        {
          windowStart: new Date("2025-12-15T10:00:00Z"),
          requestCount: 6,
        },
        6,
      ),
    ).toBe(true);
  });

  it("uses bounded exponential retry delays", () => {
    expect(getRetryDelayMs(1)).toBe(30_000);
    expect(getRetryDelayMs(2)).toBe(60_000);
    expect(getRetryDelayMs(20)).toBe(3_600_000);
  });

  it("creates a lease-bound scheduling contract with stable job identity", () => {
    const contract = createIngestionScheduleContract(
      "b42b9cbb-d121-47c6-961a-c69c1b09af03",
      "79047afb-2115-4e1b-8cf0-b2f4d0bf3651",
      new Date("2026-01-02T03:04:05.000Z"),
      "source:79047afb-2115-4e1b-8cf0-b2f4d0bf3651:2026-01-02T03:00:00.000Z",
      "a".repeat(43),
      new Date("2026-01-02T03:09:05.000Z"),
      3,
    );

    expect(contract).toMatchObject({
      jobId: "b42b9cbb-d121-47c6-961a-c69c1b09af03",
      sourceEndpointId: "79047afb-2115-4e1b-8cf0-b2f4d0bf3651",
      idempotencyKey:
        "source:79047afb-2115-4e1b-8cf0-b2f4d0bf3651:2026-01-02T03:00:00.000Z",
      retryPolicy: { attempts: 3, baseDelaySeconds: 30 },
    });
  });
});
