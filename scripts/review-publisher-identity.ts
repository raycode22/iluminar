import { stdout } from "node:process";
import { z } from "zod";
import { closeDatabase } from "../src/server/db/index.ts";
import {
  findPublisherIdentityCandidates,
  publisherIdentityRule,
  publisherRelationshipStatuses,
  recordPublisherAlias,
  recordPublisherRelationship,
} from "../src/modules/sources/identity.ts";
import {
  optional,
  parseArguments,
  required,
  runOperatorCommand,
} from "./operator-common.ts";

runOperatorCommand("Publisher identity review", async () => {
  const args = parseArguments(process.argv.slice(2), {
    name: { required: true },
    domain: {},
    entity: {},
    alias: {},
    "related-entity": {},
    "relationship-type": {},
    status: {},
    rationale: {},
    "reviewer-label": {},
    confirm: { flag: true },
  });
  const confirmed = Boolean(args.confirm);
  const reviewerLabel = optional(args, "reviewer-label");
  try {
    const candidates = await findPublisherIdentityCandidates({
      name: required(args, "name"),
      domain: optional(args, "domain"),
    });
    stdout.write(
      `Candidates for "${required(args, "name")}": ${candidates.length}.\n`,
    );
    for (const candidate of candidates) {
      stdout.write(
        `- ${candidate.entityId} ${candidate.name} [${candidate.matchStrength}] ${candidate.reasons
          .map((reason) => `${reason.kind}:${reason.value}`)
          .join(", ")}\n`,
      );
    }
    stdout.write(`${publisherIdentityRule}\n`);

    const entityId = optional(args, "entity");
    if (!entityId) return;
    const alias = optional(args, "alias");
    const relatedEntityId = optional(args, "related-entity");
    if (alias) {
      const result = await recordPublisherAlias({
        entityId,
        alias,
        confirmed,
        reviewerLabel,
      });
      stdout.write(
        result.recorded
          ? `Recorded alias "${alias}" on ${entityId} (${result.aliases.length} aliases).\n`
          : `Alias not recorded (${result.reason}).${confirmed ? "" : " Rerun with --confirm to record it."}\n`,
      );
    }
    if (relatedEntityId) {
      const relationshipType = required(args, "relationship-type");
      const status = optional(args, "status")
        ? z.enum(publisherRelationshipStatuses).parse(required(args, "status"))
        : undefined;
      const result = await recordPublisherRelationship({
        subjectEntityId: entityId,
        relatedEntityId,
        relationshipType,
        status,
        rationale: required(args, "rationale"),
        confirmed,
        reviewerLabel,
      });
      stdout.write(
        result.recorded
          ? `Recorded relationship ${result.relationshipId} (${relationshipType}) between ${entityId} and ${relatedEntityId}.\n`
          : `Relationship not recorded (${result.reason}).${confirmed ? "" : " Rerun with --confirm to record it."}\n`,
      );
    }
  } finally {
    await closeDatabase();
  }
});
