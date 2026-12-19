export type PublisherRelationship = {
  id: string;
  subjectEntityId: string;
  relatedEntityId: string;
  relationshipType: string;
  status: string;
  validFrom: Date | null;
  validTo: Date | null;
};

export type PublisherIdentity = {
  entityId: string;
  name: string;
};

/**
 * Only documented ownership or control relationships collapse publishers into
 * one group. Syndication, licensing, and mere affiliation do not make two
 * newsrooms the same publisher.
 */
const ownershipRelationshipTypes = new Set([
  "parent_organization",
  "parent_company",
  "subsidiary",
  "subsidiary_of",
  "owned_by",
  "owner",
  "legal_ownership",
  "controlling_interest",
  "controlled_by",
  "shared_publishing_group",
  "publishing_group",
  "corporate_group",
]);

export function isOwnershipRelationship(type: string): boolean {
  return ownershipRelationshipTypes.has(type.trim().toLowerCase());
}

function isEffective(relationship: PublisherRelationship, at: Date): boolean {
  if (relationship.status !== "verified") return false;
  if (relationship.validFrom && relationship.validFrom > at) return false;
  if (relationship.validTo && relationship.validTo <= at) return false;
  return true;
}

export function resolvePublisherGroups(
  publishers: PublisherIdentity[],
  relationships: PublisherRelationship[],
  at = new Date(),
): {
  groups: Map<string, string[]>;
  groupByEntity: Map<string, string>;
} {
  const parent = new Map<string, string>(
    publishers.map((publisher) => [publisher.entityId, publisher.entityId]),
  );
  const find = (id: string): string => {
    let current = id;
    while (parent.get(current) !== current) {
      current = parent.get(current) ?? current;
    }
    return current;
  };
  const union = (left: string, right: string) => {
    const leftRoot = find(left);
    const rightRoot = find(right);
    if (leftRoot !== rightRoot) parent.set(rightRoot, leftRoot);
  };

  for (const relationship of relationships) {
    if (!isOwnershipRelationship(relationship.relationshipType)) continue;
    if (!isEffective(relationship, at)) continue;
    if (
      !parent.has(relationship.subjectEntityId) ||
      !parent.has(relationship.relatedEntityId)
    ) {
      continue;
    }
    union(relationship.subjectEntityId, relationship.relatedEntityId);
  }

  const groups = new Map<string, string[]>();
  const groupByEntity = new Map<string, string>();
  for (const publisher of publishers) {
    const root = find(publisher.entityId);
    groups.set(root, [...(groups.get(root) ?? []), publisher.entityId]);
    groupByEntity.set(publisher.entityId, root);
  }
  return { groups, groupByEntity };
}

export function summarizePublisherIndependence(
  publishers: PublisherIdentity[],
  relationships: PublisherRelationship[],
  at = new Date(),
): {
  uniquePublishers: number;
  parentGroups: number;
  documentedOwnershipGroups: number;
  confirmedIndependentPublishers: number;
  unknownOwnershipPublishers: number;
  multiOutletGroups: Array<{ groupId: string; members: string[] }>;
} {
  const { groups, groupByEntity } = resolvePublisherGroups(
    publishers,
    relationships,
    at,
  );
  const documentedGroups = new Set<string>();
  const independenceAsserted = new Set<string>();
  const entitiesWithEvidence = new Set<string>();
  for (const relationship of relationships) {
    if (!isEffective(relationship, at)) continue;
    const type = relationship.relationshipType.trim().toLowerCase();
    if (isOwnershipRelationship(type)) {
      const group = groupByEntity.get(relationship.subjectEntityId);
      if (group) documentedGroups.add(group);
      entitiesWithEvidence.add(relationship.subjectEntityId);
      entitiesWithEvidence.add(relationship.relatedEntityId);
    }
    if (type === "independent_organization") {
      const group = groupByEntity.get(relationship.subjectEntityId);
      if (group) independenceAsserted.add(group);
      entitiesWithEvidence.add(relationship.subjectEntityId);
    }
  }
  const multiOutletGroups = [...groups.entries()]
    .filter(([, members]) => members.length > 1)
    .map(([groupId, members]) => ({ groupId, members }));
  const unknownOwnershipPublishers = publishers.filter(
    (publisher) =>
      !entitiesWithEvidence.has(publisher.entityId) &&
      !independenceAsserted.has(groupByEntity.get(publisher.entityId) ?? ""),
  ).length;
  return {
    uniquePublishers: publishers.length,
    parentGroups: groups.size,
    documentedOwnershipGroups: documentedGroups.size,
    // Independence is only counted when evidence explicitly asserts it.
    confirmedIndependentPublishers: independenceAsserted.size,
    unknownOwnershipPublishers,
    multiOutletGroups,
  };
}
