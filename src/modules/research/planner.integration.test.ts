import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, afterEach, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  entities,
  entityRelationships,
  researchFindings,
} from "@/server/db/schema";
import { buildResearchQueue } from "@/modules/research/planner";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

type Fixture = {
  subjectId: string;
  parentId: string;
  relationshipId: string;
  findingId: string;
};

const fixtures: Fixture[] = [];

async function createFixture(): Promise<Fixture> {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const suffix = randomUUID();
  const [subject] = await testDb
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: `Planner Subject Publisher ${suffix}`,
    })
    .returning();
  const [parent] = await testDb
    .insert(entities)
    .values({
      entityType: "organization",
      canonicalName: `Planner Parent Organization ${suffix}`,
    })
    .returning();
  const [relationship] = await testDb
    .insert(entityRelationships)
    .values({
      subjectEntityId: subject.id,
      relatedEntityId: parent.id,
      relationshipType: "parent_organization",
      status: "attributed",
      evidenceStatus: "unresolved",
      rationale: "Synthetic integration fixture; not a real ownership claim.",
    })
    .returning();
  const [finding] = await testDb
    .insert(researchFindings)
    .values({
      subjectEntityId: subject.id,
      findingType: "ownership",
      summary:
        "Synthetic integration fixture finding used only to test priority credit.",
      methodologyVersion: "research-planner-integration-v1",
      researcherLabel: "Integration fixture",
      status: "verified",
    })
    .returning();
  const fixture = {
    subjectId: subject.id,
    parentId: parent.id,
    relationshipId: relationship.id,
    findingId: finding.id,
  };
  fixtures.push(fixture);
  return fixture;
}

async function cleanup(fixture: Fixture) {
  if (!testDb) return;
  await testDb
    .delete(researchFindings)
    .where(eq(researchFindings.subjectEntityId, fixture.subjectId));
  await testDb
    .delete(entityRelationships)
    .where(eq(entityRelationships.id, fixture.relationshipId));
  await testDb
    .delete(entities)
    .where(inArray(entities.id, [fixture.subjectId, fixture.parentId]));
}

afterEach(async () => {
  for (const fixture of fixtures.splice(0)) {
    await cleanup(fixture);
  }
});

afterAll(async () => {
  await client?.end();
});

integrationDescribe("research planner database integration", () => {
  it("builds a subject-scoped queue from persisted rows and applies finding credit", async () => {
    const fixture = await createFixture();
    const items = await buildResearchQueue({
      subjectEntityId: fixture.subjectId,
    });
    expect(items).toHaveLength(1);
    const item = items[0];
    expect(item.subjectEntityId).toBe(fixture.subjectId);
    expect(item.subjectName).toContain("Planner Subject Publisher");
    expect(item.reasons.map((reason) => reason.kind)).toEqual(
      expect.arrayContaining([
        "missing_canonical_domain",
        "unverified_identity",
        "unknown_ownership",
        "missing_orientation_assessment",
        "unverified_parent_relationship",
      ]),
    );
    const parentReason = item.reasons.find(
      (reason) => reason.kind === "unverified_parent_relationship",
    );
    expect(parentReason?.observed).toContain(fixture.relationshipId);
    expect(parentReason?.observed).toContain("status 'attributed'");
    expect(item.existingFindings).toMatchObject({
      total: 1,
      verified: 1,
      creditApplied: 10,
    });
    // 25 domain + 20 identity + 20 ownership + 10 orientation + 15 parent - 10 credit.
    expect(item.priorityScore).toBe(80);
    expect(item.priorityBand).toBe("high");
  });

  it("returns nothing for an unknown subject", async () => {
    await expect(
      buildResearchQueue({ subjectEntityId: randomUUID() }),
    ).resolves.toEqual([]);
  });
});
