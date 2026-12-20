import { describe, expect, it } from "vitest";
import {
  analysisMethodologySchema,
  configurationRegistry,
  getConfigurationDefinition,
  getConfigurationDefinitionByPath,
  listConfigurationDefinitions,
  parseConfigurationValue,
  systemOperationsSchema,
} from "@/modules/configuration/registry";

describe("configuration registry", () => {
  it("registers every required namespace with safe defaults", () => {
    const paths = listConfigurationDefinitions().map(
      (definition) => definition.path,
    );
    expect(paths).toEqual(
      expect.arrayContaining([
        "ai.routing",
        "ai.limits",
        "news.providers",
        "ingestion.schedule",
        "analysis.methodology",
        "ui.defaults",
        "registration.policy",
      ]),
    );
    expect(configurationRegistry["registration.policy"].defaultValue).toBe(
      "invite_only",
    );
    expect(configurationRegistry["news.providers"].defaultValue).toEqual({
      providers: {},
    });
    expect(configurationRegistry["ui.defaults"].defaultValue).toMatchObject({
      siteName: "Iluminar",
      timeZone: "Asia/Manila",
      theme: "system",
    });
  });

  it("validates values against the registered schema", () => {
    expect(parseConfigurationValue("registration", "policy", "closed")).toBe(
      "closed",
    );
    expect(() =>
      parseConfigurationValue("registration", "policy", "everyone"),
    ).toThrow();
    expect(
      parseConfigurationValue("ai", "limits", { maxOutputTokens: 512 }),
    ).toMatchObject({ maxOutputTokens: 512, timeoutSeconds: 30 });
    expect(() =>
      parseConfigurationValue("ui", "defaults", { theme: "neon" }),
    ).toThrow();
  });

  it("rejects unregistered settings instead of storing arbitrary keys", () => {
    expect(() => getConfigurationDefinition("ui", "unknown")).toThrow(
      /Unknown configuration setting/,
    );
    expect(() => getConfigurationDefinitionByPath("ai.nope")).toThrow(
      /Unknown configuration setting/,
    );
  });
});

describe("expanded configuration schemas", () => {
  it("keeps existing analysis methodology values backward compatible", () => {
    const framingId = "321f0a29-1f91-4e31-b312-2a54f6edaf98";
    const parsed = analysisMethodologySchema.parse({
      activeMethodologyVersionIds: { framing: framingId },
      coverageSufficiencyPolicy: {
        minimumItems: 5,
        minimumPublishers: 2,
        minimumClassificationCoverage: 0.5,
      },
    });
    expect(parsed.activeMethodologyVersionIds).toEqual({ framing: framingId });
    expect(parsed.coverageSufficiencyPolicy).toMatchObject({
      enabled: false,
      minimumItems: 5,
      minimumPublishers: 2,
      minimumClassificationCoverage: 0.5,
    });
    expect(parsed.framingMethodologyVersionId).toBeNull();
    expect(parsed.relevanceMethodologyVersionId).toBeNull();
    expect(parsed.sensationalismLexiconVersion).toBeNull();
    expect(parsed.analysisThresholds).toEqual({
      confidenceFloor: 40,
      escalationCeiling: 70,
      minimumStoryMatchScore: 50,
    });
    expect(parsed.reviewEscalationPolicy).toEqual({
      confidenceThreshold: 70,
      requireEvidence: true,
    });
  });

  it("rejects analysis thresholds outside 0-100", () => {
    expect(() =>
      analysisMethodologySchema.parse({
        analysisThresholds: { confidenceFloor: 101 },
      }),
    ).toThrow();
    expect(() =>
      analysisMethodologySchema.parse({
        reviewEscalationPolicy: { confidenceThreshold: -1 },
      }),
    ).toThrow();
    expect(
      analysisMethodologySchema.parse({
        analysisThresholds: { minimumStoryMatchScore: 100 },
      }).analysisThresholds.minimumStoryMatchScore,
    ).toBe(100);
  });

  it("validates system operations defaults and bounded retention", () => {
    const defaults = systemOperationsSchema.parse({});
    expect(defaults).toEqual({
      maintenanceMode: { enabled: false, message: "" },
      featureAvailability: {
        readerAnalysis: true,
        adminCenter: true,
        backgroundWorkers: true,
      },
      defaultTimeZone: "Asia/Manila",
      defaultLanguage: "en",
      sessionRetentionDays: 7,
    });
    expect(
      systemOperationsSchema.parse({ sessionRetentionDays: 1 })
        .sessionRetentionDays,
    ).toBe(1);
    expect(
      systemOperationsSchema.parse({ sessionRetentionDays: 365 })
        .sessionRetentionDays,
    ).toBe(365);
    expect(() =>
      systemOperationsSchema.parse({ sessionRetentionDays: 0 }),
    ).toThrow();
    expect(() =>
      systemOperationsSchema.parse({ sessionRetentionDays: 366 }),
    ).toThrow();
  });
});
