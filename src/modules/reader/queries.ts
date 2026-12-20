import { and, count, desc, eq, gte, ilike, lte, or, sql } from "drizzle-orm";
import { db } from "@/server/db";
import {
  contentItems,
  entities,
  providerArticleProvenance,
  sourceEndpoints,
  storyClusterItems,
  storyClusters,
} from "@/server/db/schema";
import {
  cleanDisplayText,
  cleanPermittedExcerpt,
} from "@/modules/articles/text";
import {
  presentPublisherName,
  resolvedProviderKey,
  resolvedPublisherDomain,
  resolvedPublisherName,
} from "@/modules/articles/queries";

const readerDate = sql<Date>`coalesce(${contentItems.publishedAt}, ${contentItems.collectedAt})`;
const readerOrder = sql`${readerDate} desc`;

export type ReaderArticleFilters = {
  page?: number;
  pageSize?: number;
  search?: string;
  category?: string;
  endpointId?: string;
  relevance?: string;
  publishedFrom?: string;
  publishedTo?: string;
};

/**
 * Reader-facing article projection. Publisher attribution resolves to the
 * original publisher recorded in provider provenance before falling back to
 * the collection endpoint owner.
 */
export async function listReaderArticles(filters: ReaderArticleFilters = {}) {
  const page = filters.page ?? 1;
  const pageSize = filters.pageSize ?? 12;
  const conditions = [];
  if (filters.search) {
    const pattern = `%${filters.search}%`;
    conditions.push(
      or(
        ilike(contentItems.title, pattern),
        ilike(contentItems.canonicalUrl, pattern),
        sql`${resolvedPublisherName} ilike ${pattern}`,
        sql`${contentItems.permittedExcerpt} ilike ${pattern}`,
      ),
    );
  }
  if (filters.category) {
    conditions.push(eq(contentItems.category, filters.category));
  }
  if (filters.endpointId) {
    conditions.push(eq(contentItems.endpointId, filters.endpointId));
  }
  if (filters.relevance) {
    conditions.push(
      eq(contentItems.relevanceClassification, filters.relevance),
    );
  }
  if (filters.publishedFrom) {
    conditions.push(
      gte(contentItems.publishedAt, new Date(filters.publishedFrom)),
    );
  }
  if (filters.publishedTo) {
    conditions.push(
      lte(contentItems.publishedAt, new Date(filters.publishedTo)),
    );
  }
  const where = conditions.length ? and(...conditions) : undefined;
  const offset = (page - 1) * pageSize;

  const [rows, [{ value: total }]] = await Promise.all([
    db
      .select({
        id: contentItems.id,
        title: contentItems.title,
        canonicalUrl: contentItems.canonicalUrl,
        author: contentItems.author,
        publishedAt: contentItems.publishedAt,
        collectedAt: contentItems.collectedAt,
        preferredAt: readerDate,
        permittedExcerpt: contentItems.permittedExcerpt,
        language: contentItems.language,
        category: contentItems.category,
        imageUrl: contentItems.imageUrl,
        relevanceClassification: contentItems.relevanceClassification,
        publisherName: resolvedPublisherName,
        publisherDomain: resolvedPublisherDomain,
        providerKey: resolvedProviderKey,
        endpointId: sourceEndpoints.id,
        endpointUrl: sourceEndpoints.url,
        storyId: storyClusterItems.storyClusterId,
        storyTitle: storyClusters.title,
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
      .orderBy(readerOrder, desc(contentItems.id))
      .limit(pageSize)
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
      permittedExcerpt: cleanPermittedExcerpt(row.permittedExcerpt),
      category: row.category ? cleanDisplayText(row.category) : null,
      storyTitle: row.storyTitle ? cleanDisplayText(row.storyTitle) : null,
      publisherName: presentPublisherName(row.publisherName),
    })),
    pagination: {
      page,
      pageSize,
      total,
      totalPages: Math.ceil(total / pageSize),
    },
  };
}

export type ReaderArticle = Awaited<
  ReturnType<typeof listReaderArticles>
>["rows"][number];

export async function listReaderCategoryFacets() {
  const rows = await db
    .select({ category: contentItems.category, articleCount: count() })
    .from(contentItems)
    .where(
      sql`${contentItems.category} is not null and ${contentItems.category} <> ''`,
    )
    .groupBy(contentItems.category)
    .orderBy(desc(count()))
    .limit(60);
  return rows.map((row) => ({
    category: cleanDisplayText(row.category ?? ""),
    articleCount: row.articleCount,
  }));
}

export async function listReaderPublisherFacets(limit = 40) {
  const rows = await db
    .select({
      name: resolvedPublisherName,
      domain: resolvedPublisherDomain,
      articleCount: count(contentItems.id),
    })
    .from(contentItems)
    .innerJoin(sourceEndpoints, eq(contentItems.endpointId, sourceEndpoints.id))
    .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    .groupBy(resolvedPublisherName, resolvedPublisherDomain)
    .orderBy(desc(count(contentItems.id)))
    .limit(limit);
  const merged = new Map<
    string,
    { name: string; domain: string | null; articleCount: number }
  >();
  for (const row of rows) {
    const name = presentPublisherName(row.name);
    const existing = merged.get(name);
    if (existing) {
      existing.articleCount += row.articleCount;
      existing.domain ??= row.domain;
    } else {
      merged.set(name, {
        name,
        domain: row.domain,
        articleCount: row.articleCount,
      });
    }
  }
  return [...merged.values()].sort((a, b) => b.articleCount - a.articleCount);
}

export async function getReaderStats() {
  const [[articles], [stories], [publishers], [activeSources], [latest]] =
    await Promise.all([
      db.select({ value: count() }).from(contentItems),
      db.select({ value: count() }).from(storyClusters),
      db
        .select({
          value: sql<string>`count(distinct ${resolvedPublisherName})`,
        })
        .from(contentItems)
        .innerJoin(
          sourceEndpoints,
          eq(contentItems.endpointId, sourceEndpoints.id),
        )
        .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id)),
      db
        .select({ value: count() })
        .from(sourceEndpoints)
        .where(eq(sourceEndpoints.status, "active")),
      db
        .select({ value: sql<Date | null>`max(${contentItems.collectedAt})` })
        .from(contentItems),
    ]);
  return {
    articles: articles.value,
    stories: stories.value,
    publishers: Number(publishers.value),
    activeSources: activeSources.value,
    latestCollection: latest.value,
  };
}

export async function listReaderStories(
  options: { limit?: number; minPublishers?: number; search?: string } = {},
) {
  const rows = await db
    .select({
      id: storyClusters.id,
      title: storyClusters.title,
      summary: storyClusters.summary,
      reviewStatus: storyClusters.reviewStatus,
      methodVersion: storyClusters.methodVersion,
      updatedAt: storyClusters.updatedAt,
      itemCount: count(storyClusterItems.contentItemId),
      publisherCount: sql<string>`count(distinct ${resolvedPublisherName})`,
      earliestPublished: sql<Date | null>`min(coalesce(${contentItems.publishedAt}, ${contentItems.collectedAt}))`,
      latestPublished: sql<Date | null>`max(coalesce(${contentItems.publishedAt}, ${contentItems.collectedAt}))`,
      latestTitle: sql<
        string | null
      >`(array_agg(${contentItems.title} order by coalesce(${contentItems.publishedAt}, ${contentItems.collectedAt}) desc))[1]`,
      latestExcerpt: sql<
        string | null
      >`(array_agg(${contentItems.permittedExcerpt} order by coalesce(${contentItems.publishedAt}, ${contentItems.collectedAt}) desc))[1]`,
    })
    .from(storyClusters)
    .innerJoin(
      storyClusterItems,
      eq(storyClusterItems.storyClusterId, storyClusters.id),
    )
    .innerJoin(
      contentItems,
      eq(storyClusterItems.contentItemId, contentItems.id),
    )
    .innerJoin(sourceEndpoints, eq(contentItems.endpointId, sourceEndpoints.id))
    .innerJoin(entities, eq(sourceEndpoints.ownerEntityId, entities.id))
    .where(
      options.search
        ? ilike(storyClusters.title, `%${options.search}%`)
        : undefined,
    )
    .groupBy(storyClusters.id)
    .having(
      sql`count(distinct ${resolvedPublisherName}) >= ${options.minPublishers ?? 1}`,
    )
    .orderBy(
      desc(
        sql`max(coalesce(${contentItems.publishedAt}, ${contentItems.collectedAt}))`,
      ),
    )
    .limit(options.limit ?? 24);

  return rows.map((row) => ({
    ...row,
    title: cleanDisplayText(row.title),
    summary: cleanPermittedExcerpt(row.summary),
    latestTitle: row.latestTitle ? cleanDisplayText(row.latestTitle) : null,
    latestExcerpt: cleanPermittedExcerpt(row.latestExcerpt),
    publisherCount: Number(row.publisherCount),
  }));
}

export async function listProviderProvenanceForArticle(contentItemId: string) {
  return db
    .select({
      providerKey: providerArticleProvenance.providerKey,
      providerArticleId: providerArticleProvenance.providerArticleId,
      publisherName: providerArticleProvenance.publisherName,
      publisherDomain: providerArticleProvenance.publisherDomain,
      disposition: providerArticleProvenance.disposition,
      relevanceClassification:
        providerArticleProvenance.relevanceClassification,
      fetchedAt: providerArticleProvenance.fetchedAt,
    })
    .from(providerArticleProvenance)
    .where(eq(providerArticleProvenance.contentItemId, contentItemId))
    .orderBy(desc(providerArticleProvenance.fetchedAt));
}

export async function searchReaderStories(search: string, limit = 10) {
  const pattern = `%${search}%`;
  return db
    .select({
      id: storyClusters.id,
      title: storyClusters.title,
      reviewStatus: storyClusters.reviewStatus,
      updatedAt: storyClusters.updatedAt,
    })
    .from(storyClusters)
    .where(ilike(storyClusters.title, pattern))
    .orderBy(desc(storyClusters.updatedAt))
    .limit(limit);
}
