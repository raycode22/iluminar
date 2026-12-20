import { describe, expect, it } from "vitest";
import { redactSensitive } from "@/modules/agents/redaction";

describe("redactSensitive", () => {
  it("redacts credential-bearing keys at any depth", () => {
    expect(
      redactSensitive({
        title: "Public task",
        apiKey: "secret-value",
        nested: { password: "hunter2", authorization: "Bearer abc" },
        list: [{ clientSecret: "shh" }],
      }),
    ).toEqual({
      title: "Public task",
      apiKey: "[redacted]",
      nested: { password: "[redacted]", authorization: "[redacted]" },
      list: [{ clientSecret: "[redacted]" }],
    });
  });

  it("keeps token counts and ordinary fields", () => {
    expect(
      redactSensitive({ inputTokens: 12, outputTokens: 3, model: "gemma" }),
    ).toEqual({ inputTokens: 12, outputTokens: 3, model: "gemma" });
  });

  it("bounds very deep structures", () => {
    let value: unknown = "leaf";
    for (let index = 0; index < 12; index += 1) value = { nested: value };
    expect(JSON.stringify(redactSensitive(value))).toContain("[truncated]");
  });
});
