import {
  and,
  count,
  desc,
  eq,
  gte,
  ilike,
  inArray,
  lte,
  or,
  sql,
} from "drizzle-orm";
import { db } from "@/server/db";
import {
  contentItems,
  entities,
  entityRelationships,
  sourceEndpoints,
  storyClusterItems,
  storyClusters,
  storyMatchCandidates,
} from "@/server/db/schema";
import { summarizePublisherIndependence } from "@/modules/sources/independence";
import {
  cleanDisplayText,
  cleanPermittedExcerpt,
} from "@/modules/articles/text";

/**
 * Provider-sourced records belong to an API collection endpoint, but the
 * article was published elsewhere. The first recorded provider observation
 * carries the original publisher attribution and is preferred for display.
 */
export const resolvedPublisherName = sql<string>`coalesce(
  (
    select p.publisher_name
    from provider_article_provenance p
    where p.content_item_id = ${contentItems.id}
    order by p.fetched_at asc, p.id asc
    limit 1
  ),
  ${entities.canonicalName}
)`;

export const resolvedPublisherDomain = sql<string | null>`(
  select p.publisher_domain
  from provider_article_provenance p
  where p.content_item_id = ${contentItems.id}
  order by p.fetched_at asc, p.id asc
  limit 1
)`;

export const resolvedProviderKey = sql<string | null>`(
  select p.provider_key
  from provider_article_provenance p
  where p.content_item_id = ${contentItems.id}
  order by p.fetched_at asc, p.id asc
  limit 1
)`;

export function presentPublisherName(value: string): string {
  return cleanDisplayText(value).replace(/^www\./i, "");
}

export type ArticleListQuery = {
  page: number;
  pageSize: number;
  search: string;
  category?: string;
  language?: string;
  endpointId?: string;
  publishedFrom?: string;
  publishedTo?: string;
  includeUndated?: boolean;
  relevance?: "confirmed" | "probable" | "uncertain" | "not_relevant";
};

export async function listRealArticles(query: ArticleListQuery) {
  const filters = [];
  if (query.search) {
    const pattern = `%${query.search}%`;
    filters.push(
      or(
        ilike(contentItems.title, pattern),
        ilike(contentItems.canonicalUrl, pattern),
        ilike(entities.canonicalName, pattern),
      ),
    );
  }
  if (query.category) {
    filters.push(eq(contentItems.category, query.category));
  }
  if (query.language) {
    filters.push(eq(contentItems.language, query.language));
  }
  if (query.endpointId) {
    filters.push(eq(contentItems.endpointId, query.endpointId));
  }
  if (query.relevance) {
    filters.push(eq(contentItems.relevanceClassification, query.relevance));
  }
  if (query.publishedFrom) {
    filters.push(gte(contentItems.publishedAt, new Date(query.publishedFrom)));
  }
  if (query.publishedTo) {
    filters.push(lte(contentItems.publishedAt, new Date(query.publishedTo)));
  }
  if (!query.includeUndated && (query.publishedFrom || query.publishedTo)) {
    filters.push(sql`${contentItems.publishedAt} IS NOT NULL`);
  }
  const where = filters.length ? and(...filters) : undefined;
  const offset = (query.page - 1) * query.pageSize;

  const [rows, [{ value: total }]] = await Promise.all([
    db
      .select({
        id: contentItems.id,
        title: contentItems.title,
        canonicalUrl: contentItems.canonicalUrl,
        author: contentItems.author,
        publishedAt: contentItems.publishedAt,
        collectedAt: contentItems.collectedAt,
        updatedAt: contentItems.updatedAt,
        permittedExcerpt: contentItems.permittedExcerpt,
        language: contentItems.language,
        category: contentItems.category,
        imageUrl: contentItems.imageUrl,
        externalGuid: contentItems.externalGuid,
        acquisitionMethod: contentItems.acquisitionMethod,
        extractionVersion: contentItems.extractionVersion,
        fingerprint: contentItems.fingerprint,
        ingestionRunId: contentItems.ingestionRunId,
        provenance: contentItems.provenance,
        relevanceClassification: contentItems.relevanceClassification,
        relevanceConfidence: contentItems.relevanceConfidence,
        relevanceClassifierVersion: contentItems.relevanceClassifierVersion,
        publisherId: entities.id,
        publisherName: resolvedPublisherName,
        publisherDomain: resolvedPublisherDomain,
        providerKey: resolvedProviderKey,
        endpointId: sourceEndpoints.id,
        endpointUrl: sourceEndpoints.url,
        storyId: storyClusterItems.storyClusterId,
        storyTitle: storyClusters.title,
        storyReviewStatus: storyClusters.reviewStatus,
        inclusionReviewStatus: storyClusterItems.reviewStatus,
        matchConfidence: storyClusterItems.matchConfidence,
      })
      .from(contentItems)
      .innerJoin(
        sourceEndpoints,
        eq(contentItems.endpointId, sourceEndpoints.id),
      )
      .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
      .leftJoin(
        storyClusterItems,
        eq(storyClusterItems.contentItemId, contentItems.id),
      )
      .leftJoin(
        storyClusters,
        eq(storyClusterItems.storyClusterId, storyClusters.id),
      )
      .where(where)
      .orderBy(desc(contentItems.collectedAt), desc(contentItems.id))
      .limit(query.pageSize)
      .offset(offset),
    db
      .select({ value: count() })
      .from(contentItems)
      .innerJoin(
        sourceEndpoints,
        eq(contentItems.endpointId, sourceEndpoints.id),
      )
      .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
      .where(where),
  ]);

  return {
    rows: rows.map((row) => ({
      ...row,
      title: cleanDisplayText(row.title),
      publisherName: presentPublisherName(row.publisherName),
      permittedExcerpt: cleanPermittedExcerpt(row.permittedExcerpt),
      storyTitle: row.storyTitle ? cleanDisplayText(row.storyTitle) : null,
    })),
    pagination: {
      page: query.page,
      pageSize: query.pageSize,
      total,
      totalPages: Math.ceil(total / query.pageSize),
    },
  };
}

export async function getRealArticle(articleId: string) {
  const [row] = await db
    .select({
      article: contentItems,
      publisherName: resolvedPublisherName,
      publisherDomain: resolvedPublisherDomain,
      providerKey: resolvedProviderKey,
      publisherId: entities.id,
      endpointUrl: sourceEndpoints.url,
      endpointStatus: sourceEndpoints.status,
      storyId: storyClusterItems.storyClusterId,
      storyTitle: storyClusters.title,
      storyReviewStatus: storyClusters.reviewStatus,
      inclusionReviewStatus: storyClusterItems.reviewStatus,
      matchConfidence: storyClusterItems.matchConfidence,
      matchingMethod: storyClusterItems.methodVersion,
    })
    .from(contentItems)
    .innerJoin(sourceEndpoints, eq(contentItems.endpointId, sourceEndpoints.id))
    .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    .leftJoin(
      storyClusterItems,
      eq(storyClusterItems.contentItemId, contentItems.id),
    )
    .leftJoin(
      storyClusters,
      eq(storyClusterItems.storyClusterId, storyClusters.id),
    )
    .where(eq(contentItems.id, articleId))
    .limit(1);
  if (!row) return null;
  return {
    ...row,
    publisherName: presentPublisherName(row.publisherName),
    storyTitle: row.storyTitle ? cleanDisplayText(row.storyTitle) : null,
    article: {
      ...row.article,
      title: cleanDisplayText(row.article.title),
      author: row.article.author ? cleanDisplayText(row.article.author) : null,
      category: row.article.category
        ? cleanDisplayText(row.article.category)
        : null,
      permittedExcerpt: cleanPermittedExcerpt(row.article.permittedExcerpt),
    },
  };
}

export async function listArticleSourceFacets() {
  return db
    .select({
      endpointId: sourceEndpoints.id,
      publisherName: entities.canonicalName,
      articleCount: count(contentItems.id),
    })
    .from(contentItems)
    .innerJoin(sourceEndpoints, eq(contentItems.endpointId, sourceEndpoints.id))
    .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    .groupBy(sourceEndpoints.id, entities.canonicalName)
    .orderBy(entities.canonicalName);
}

export async function listArticleLanguageFacets() {
  return db
    .select({
      language: contentItems.language,
      articleCount: count(contentItems.id),
    })
    .from(contentItems)
    .where(
      sql`${contentItems.language} is not null and ${contentItems.language} <> ''`,
    )
    .groupBy(contentItems.language)
    .orderBy(desc(count(contentItems.id)));
}

export async function listPublishedSourceOptions() {
  return db
    .select({
      endpointId: sourceEndpoints.id,
      publisherName: entities.canonicalName,
      url: sourceEndpoints.url,
    })
    .from(sourceEndpoints)
    .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    .where(eq(sourceEndpoints.status, "active"))
    .orderBy(entities.canonicalName);
}

export async function listRealStories() {
  const rows = await db
    .select({
      story: storyClusters,
      itemCount: count(storyClusterItems.contentItemId),
      publisherCount: sql<number>`count(distinct ${contentItems.endpointId})`,
      earliestPublished: sql<Date | null>`min(${contentItems.publishedAt})`,
      latestPublished: sql<Date | null>`max(${contentItems.publishedAt})`,
    })
    .from(storyClusters)
    .leftJoin(
      storyClusterItems,
      eq(storyClusterItems.storyClusterId, storyClusters.id),
    )
    .leftJoin(
      contentItems,
      and(
        eq(storyClusterItems.contentItemId, contentItems.id),
        eq(contentItems.relevanceClassification, "confirmed"),
      ),
    )
    .groupBy(storyClusters.id)
    .orderBy(desc(storyClusters.updatedAt))
    .limit(100);
  return rows.map((row) => ({
    ...row,
    story: { ...row.story, title: cleanDisplayText(row.story.title) },
  }));
}

export async function getRealStory(storyId: string) {
  const [story] = await db
    .select()
    .from(storyClusters)
    .where(eq(storyClusters.id, storyId))
    .limit(1);
  if (!story) return null;
  const items = await db
    .select({
      contentItemId: contentItems.id,
      title: contentItems.title,
      canonicalUrl: contentItems.canonicalUrl,
      publishedAt: contentItems.publishedAt,
      collectedAt: contentItems.collectedAt,
      language: contentItems.language,
      languageSource: contentItems.languageSource,
      contentMode: contentItems.contentMode,
      author: contentItems.author,
      permittedExcerpt: contentItems.permittedExcerpt,
      imageUrl: contentItems.imageUrl,
      category: contentItems.category,
      publisherId: entities.id,
      publisherName: resolvedPublisherName,
      publisherDomain: resolvedPublisherDomain,
      providerKey: resolvedProviderKey,
      geographicCoverage: sourceEndpoints.geographicCoverage,
      matchConfidence: storyClusterItems.matchConfidence,
      methodVersion: storyClusterItems.methodVersion,
      inclusionStatus: storyClusterItems.inclusionStatus,
      reviewStatus: storyClusterItems.reviewStatus,
      rationale: storyClusterItems.rationale,
    })
    .from(storyClusterItems)
    .innerJoin(
      contentItems,
      eq(storyClusterItems.contentItemId, contentItems.id),
    )
    .innerJoin(sourceEndpoints, eq(contentItems.endpointId, sourceEndpoints.id))
    .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    .where(eq(storyClusterItems.storyClusterId, storyId))
    .orderBy(contentItems.publishedAt);
  return {
    story: {
      ...story,
      title: cleanDisplayText(story.title),
      summary: cleanPermittedExcerpt(story.summary),
    },
    items: items.map((item) => ({
      ...item,
      title: cleanDisplayText(item.title),
      publisherName: presentPublisherName(item.publisherName),
      author: item.author ? cleanDisplayText(item.author) : null,
      permittedExcerpt: cleanPermittedExcerpt(item.permittedExcerpt),
      category: item.category ? cleanDisplayText(item.category) : null,
    })),
  };
}

export async function listReviewCandidates() {
  return db
    .select({
      candidateId: storyMatchCandidates.id,
      score: storyMatchCandidates.score,
      signals: storyMatchCandidates.signals,
      rationale: storyMatchCandidates.rationale,
      methodVersion: storyMatchCandidates.methodVersion,
      createdAt: storyMatchCandidates.createdAt,
      contentItemId: contentItems.id,
      articleTitle: contentItems.title,
      articleUrl: contentItems.canonicalUrl,
      storyId: storyClusters.id,
      storyTitle: storyClusters.title,
    })
    .from(storyMatchCandidates)
    .innerJoin(
      contentItems,
      eq(storyMatchCandidates.contentItemId, contentItems.id),
    )
    .innerJoin(
      storyClusters,
      eq(storyMatchCandidates.candidateStoryId, storyClusters.id),
    )
    .where(eq(storyMatchCandidates.decision, "needs_review"))
    .orderBy(desc(storyMatchCandidates.score))
    .limit(100);
}

export async function getPublisherDiversity() {
  // API provider endpoints are delivery channels, not publishers. Their owner
  // entities are excluded from identity and independence accounting.
  const publisherRows = await db
    .selectDistinct({
      entityId: entities.id,
      name: entities.canonicalName,
    })
    .from(contentItems)
    .innerJoin(sourceEndpoints, eq(contentItems.endpointId, sourceEndpoints.id))
    .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    .where(sql`${entities.metadata}->>'apiProvider' is distinct from 'true'`);

  const attributedRows = await db
    .select({ name: resolvedPublisherName, articleCount: count() })
    .from(contentItems)
    .innerJoin(sourceEndpoints, eq(contentItems.endpointId, sourceEndpoints.id))
    .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    .groupBy(resolvedPublisherName)
    .orderBy(desc(count()));

  const relationships = publisherRows.length
    ? await db
        .select({
          id: entityRelationships.id,
          subjectEntityId: entityRelationships.subjectEntityId,
          relatedEntityId: entityRelationships.relatedEntityId,
          relationshipType: entityRelationships.relationshipType,
          status: entityRelationships.status,
          validFrom: entityRelationships.validFrom,
          validTo: entityRelationships.validTo,
        })
        .from(entityRelationships)
        .where(
          inArray(
            entityRelationships.subjectEntityId,
            publisherRows.map((row) => row.entityId),
          ),
        )
    : [];

  const languages = await db
    .select({
      language: contentItems.language,
      count: count(),
    })
    .from(contentItems)
    .groupBy(contentItems.language)
    .orderBy(desc(count()));

  const registeredNames = new Set(
    publisherRows.map((row) => presentPublisherName(row.name).toLowerCase()),
  );
  const attributedPublisherNames = attributedRows.map((row) => ({
    name: presentPublisherName(row.name),
    articleCount: row.articleCount,
  }));
  return {
    ...summarizePublisherIndependence(publisherRows, relationships),
    publishers: publisherRows,
    languages,
    attributedPublisherNames,
    attributionOnlyPublisherNames: attributedPublisherNames.filter(
      (row) => !registeredNames.has(row.name.toLowerCase()),
    ),
  };
}
