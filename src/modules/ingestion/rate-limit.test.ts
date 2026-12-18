import { describe, expect, it } from "vitest";
import {
  getIngestionWindow,
  isIngestionRateExceeded,
} from "@/modules/ingestion/rate-limit";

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
});
