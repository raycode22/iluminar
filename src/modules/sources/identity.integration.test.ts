import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import { auditEvents, entities, entityRelationships } from "@/server/db/schema";
import {
  findPublisherIdentityCandidates,
  recordPublisherAlias,
  recordPublisherRelationship,
} from "@/modules/sources/identity";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

async function createPublisher(options: {
  name: string;
  aliases?: string[];
  domain?: string | null;
}) {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const [entity] = await testDb
    .insert(entities)
    .values({
      entityType: "publisher",
      canonicalName: options.name,
      aliases: options.aliases ?? [],
      canonicalDomain: options.domain ?? null,
    })
    .returning();
  return entity;
}

async function cleanup(entityIds: string[]) {
  if (!testDb || entityIds.length === 0) return;
  await testDb
    .delete(auditEvents)
    .where(inArray(auditEvents.targetId, entityIds));
  await testDb
    .delete(entityRelationships)
    .where(inArray(entityRelationships.subjectEntityId, entityIds));
  await testDb.delete(entities).where(inArray(entities.id, entityIds));
}

integrationDescribe("publisher identity candidates", () => {
  it("reports explicit match strengths without merging entities", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const suffix = randomUUID();
    const domain = `identity-${suffix}.example`;
    const primary = await createPublisher({
      name: `Identity Publisher ${suffix}`,
      aliases: [`Identity Alias ${suffix}`],
      domain: `https://www.${domain}/about`,
    });
    const similar = await createPublisher({
      name: `Identity Publisher ${suffix} Network`,
    });
    const ids = [primary.id, similar.id];
    try {
      const before = await testDb.select().from(entities);
      const byDomain = await findPublisherIdentityCandidates({
        name: "Unrelated Input",
        domain,
      });
      expect(
        byDomain.find((candidate) => candidate.entityId === primary.id),
      ).toMatchObject({
        matchStrength: "verified_domain",
        canonicalDomain: domain,
      });
      expect(
        byDomain
          .find((candidate) => candidate.entityId === primary.id)
          ?.reasons.map((reason) => reason.kind),
      ).toContain("normalized_domain");

      const byName = await findPublisherIdentityCandidates({
        name: `identity publisher ${suffix.toUpperCase()}`,
      });
      expect(
        byName.find((candidate) => candidate.entityId === primary.id),
      ).toMatchObject({ matchStrength: "exact_name" });

      const byAlias = await findPublisherIdentityCandidates({
        name: `Identity Alias ${suffix}`,
      });
      expect(
        byAlias
          .find((candidate) => candidate.entityId === primary.id)
          ?.reasons.map((reason) => reason.kind),
      ).toContain("alias");

      const bySimilarity = await findPublisherIdentityCandidates({
        name: `Identity Publisher ${suffix} Networ`,
      });
      expect(
        bySimilarity.find((candidate) => candidate.entityId === similar.id)
          ?.matchStrength,
      ).toBe("similar_name");

      const after = await testDb.select().from(entities);
      expect(after).toHaveLength(before.length);
      const [stored] = await testDb
        .select()
        .from(entities)
        .where(eq(entities.id, primary.id));
      expect(stored.aliases).toEqual([`Identity Alias ${suffix}`]);
    } finally {
      await cleanup(ids);
    }
  });

  it("requires confirmation before recording a reviewed alias", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const suffix = randomUUID();
    const publisher = await createPublisher({
      name: `Alias Publisher ${suffix}`,
    });
    try {
      const unconfirmed = await recordPublisherAlias({
        entityId: publisher.id,
        alias: `Reviewed Alias ${suffix}`,
        confirmed: false,
        reviewerLabel: "Test reviewer",
      });
      expect(unconfirmed).toMatchObject({
        recorded: false,
        reason: "confirmation_required",
        aliases: [],
      });
      const confirmed = await recordPublisherAlias({
        entityId: publisher.id,
        alias: `Reviewed Alias ${suffix}`,
        confirmed: true,
        reviewerLabel: "Test reviewer",
      });
      expect(confirmed.recorded).toBe(true);
      expect(confirmed.aliases).toEqual([`Reviewed Alias ${suffix}`]);
      const duplicate = await recordPublisherAlias({
        entityId: publisher.id,
        alias: `  reviewed   alias ${suffix} `,
        confirmed: true,
      });
      expect(duplicate).toMatchObject({
        recorded: false,
        reason: "already_present",
      });
      const audits = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, publisher.id));
      expect(audits).toHaveLength(1);
      expect(audits[0]).toMatchObject({
        action: "source.identity.alias_recorded",
        targetType: "entity",
      });
    } finally {
      await cleanup([publisher.id]);
    }
  });

  it("requires confirmation before recording a relationship and rejects duplicates", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const suffix = randomUUID();
    const subject = await createPublisher({
      name: `Subject Publisher ${suffix}`,
    });
    const related = await createPublisher({
      name: `Related Publisher ${suffix}`,
    });
    const ids = [subject.id, related.id];
    try {
      const unconfirmed = await recordPublisherRelationship({
        subjectEntityId: subject.id,
        relatedEntityId: related.id,
        relationshipType: "parent_organization",
        status: "attributed",
        rationale: "Reviewed attribution from a dated corporate filing.",
        confirmed: false,
      });
      expect(unconfirmed).toMatchObject({
        recorded: false,
        reason: "confirmation_required",
        relationshipId: null,
      });
      const confirmed = await recordPublisherRelationship({
        subjectEntityId: subject.id,
        relatedEntityId: related.id,
        relationshipType: "parent_organization",
        status: "attributed",
        rationale: "Reviewed attribution from a dated corporate filing.",
        confirmed: true,
        reviewerLabel: "Test reviewer",
      });
      expect(confirmed.recorded).toBe(true);
      expect(confirmed.relationshipId).not.toBeNull();
      const duplicate = await recordPublisherRelationship({
        subjectEntityId: subject.id,
        relatedEntityId: related.id,
        relationshipType: "parent_organization",
        rationale: "Second review of the same relationship.",
        confirmed: true,
      });
      expect(duplicate).toMatchObject({
        recorded: false,
        reason: "already_exists",
      });
      await expect(
        recordPublisherRelationship({
          subjectEntityId: subject.id,
          relatedEntityId: subject.id,
          relationshipType: "parent_organization",
          rationale: "A publisher cannot own itself for this test.",
          confirmed: true,
        }),
      ).rejects.toThrow(/cannot be related to itself/i);
      const audits = await testDb
        .select()
        .from(auditEvents)
        .where(eq(auditEvents.targetId, subject.id));
      expect(
        audits.find(
          (audit) => audit.action === "source.identity.relationship_recorded",
        ),
      ).toBeTruthy();
    } finally {
      await cleanup(ids);
    }
  });
});

afterAll(async () => {
  await client?.end();
});
