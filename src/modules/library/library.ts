import { and, asc, count, desc, eq, sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "@/server/db";
import {
  contentItems,
  entities,
  followedCategories,
  followedPublishers,
  savedContentItems,
  savedStories,
  sourceEndpoints,
  storyClusterItems,
  storyClusters,
} from "@/server/db/schema";
import {
  resolvedPublisherDomain,
  resolvedPublisherName,
} from "@/modules/articles/queries";

/**
 * Reader personal library: saved articles and stories, plus followed category
 * labels and publisher attribution names.
 *
 * Categories are the free-text labels publishers supply on `content_items`,
 * not a controlled taxonomy. Publisher follows refer to the attribution name
 * shown for an article (provider provenance first, then the collection
 * endpoint owner), which is not a verified legal identity or ownership record.
 * Matching counts describe only the stored sample.
 *
 * Every function takes a `userId` and scopes every read and write to it.
 */

export const libraryListLimits = {
  min: 1,
  max: 100,
  default: 25,
} as const;

export type LibraryErrorCode =
  "invalid_input" | "content_item_not_found" | "story_not_found";

export class LibraryError extends Error {
  constructor(
    readonly code: LibraryErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = "LibraryError";
  }
}

export type LibraryPage<T> = {
  total: number;
  limit: number;
  offset: number;
  items: T[];
};

export type SaveResult = { created: boolean; savedAt: Date };
export type RemoveResult = { removed: boolean };
export type FollowResult = {
  created: boolean;
  followedAt: Date;
  value: string;
};

export type SavedArticleProjection = {
  contentItemId: string;
  title: string;
  canonicalUrl: string;
  category: string | null;
  publisherName: string;
  publisherDomain: string | null;
  publishedAt: Date | null;
  collectedAt: Date;
  storyId: string | null;
  storyTitle: string | null;
  savedAt: Date;
};

export type SavedStoryProjection = {
  storyClusterId: string;
  title: string;
  summary: string | null;
  startedAt: Date | null;
  endedAt: Date | null;
  articleCount: number;
  savedAt: Date;
};

export type FollowedCategoryProjection = {
  category: string;
  followedAt: Date;
  matchingArticleCount: number;
};

export type FollowedPublisherProjection = {
  publisherName: string;
  followedAt: Date;
  matchingArticleCount: number;
};

export type LibrarySummary = {
  savedArticles: number;
  savedStories: number;
  followedCategories: number;
  followedPublishers: number;
  latestSavedArticles: SavedArticleProjection[];
  latestSavedStories: SavedStoryProjection[];
};

const userIdSchema = z.string().uuid();

const paginationSchema = z.object({
  limit: z
    .number()
    .int()
    .min(libraryListLimits.min)
    .max(libraryListLimits.max)
    .default(libraryListLimits.default),
  offset: z.number().int().min(0).default(0),
});

const listSchema = paginationSchema.extend({ userId: userIdSchema });
const saveArticleSchema = z.object({
  userId: userIdSchema,
  contentItemId: userIdSchema,
});
const saveStorySchema = z.object({
  userId: userIdSchema,
  storyClusterId: userIdSchema,
});
const followCategorySchema = z.object({
  userId: userIdSchema,
  category: z.string().trim().min(1).max(200),
});
const followPublisherSchema = z.object({
  userId: userIdSchema,
  publisherName: z.string().trim().min(1).max(300),
});
const summarySchema = z.object({
  userId: userIdSchema,
  latestLimit: z.number().int().min(1).max(25).default(5),
});

export type SaveArticleInput = z.input<typeof saveArticleSchema>;
export type SaveStoryInput = z.input<typeof saveStorySchema>;
export type FollowCategoryInput = z.input<typeof followCategorySchema>;
export type FollowPublisherInput = z.input<typeof followPublisherSchema>;
export type ListLibraryInput = z.input<typeof listSchema>;

function parseInput<T>(schema: z.ZodType<T>, input: unknown): T {
  const result = schema.safeParse(input);
  if (!result.success) {
    throw new LibraryError(
      "invalid_input",
      "Invalid library input.",
      result.error.flatten(),
    );
  }
  return result.data;
}

/** Trim and collapse whitespace; comparison elsewhere is case-insensitive. */
export function normalizeLibraryLabel(value: string): string {
  return value.trim().replace(/\s+/g, " ");
}

async function savedArticleAt(
  userId: string,
  contentItemId: string,
): Promise<Date | null> {
  const [row] = await db
    .select({ savedAt: savedContentItems.savedAt })
    .from(savedContentItems)
    .where(
      and(
        eq(savedContentItems.userId, userId),
        eq(savedContentItems.contentItemId, contentItemId),
      ),
    )
    .limit(1);
  return row?.savedAt ?? null;
}

async function savedStoryAt(
  userId: string,
  storyClusterId: string,
): Promise<Date | null> {
  const [row] = await db
    .select({ savedAt: savedStories.savedAt })
    .from(savedStories)
    .where(
      and(
        eq(savedStories.userId, userId),
        eq(savedStories.storyClusterId, storyClusterId),
      ),
    )
    .limit(1);
  return row?.savedAt ?? null;
}

export async function saveArticle(
  input: SaveArticleInput,
): Promise<SaveResult> {
  const { userId, contentItemId } = parseInput(saveArticleSchema, input);
  const existing = await savedArticleAt(userId, contentItemId);
  if (existing) return { created: false, savedAt: existing };

  const [item] = await db
    .select({ id: contentItems.id })
    .from(contentItems)
    .where(eq(contentItems.id, contentItemId))
    .limit(1);
  if (!item) {
    throw new LibraryError(
      "content_item_not_found",
      `Content item ${contentItemId} does not exist.`,
    );
  }

  const [inserted] = await db
    .insert(savedContentItems)
    .values({ userId, contentItemId })
    .onConflictDoNothing()
    .returning({ savedAt: savedContentItems.savedAt });
  if (inserted) return { created: true, savedAt: inserted.savedAt };

  const raced = await savedArticleAt(userId, contentItemId);
  if (!raced) {
    throw new LibraryError(
      "content_item_not_found",
      `Content item ${contentItemId} could not be saved.`,
    );
  }
  return { created: false, savedAt: raced };
}

export async function removeArticle(
  input: SaveArticleInput,
): Promise<RemoveResult> {
  const { userId, contentItemId } = parseInput(saveArticleSchema, input);
  const removed = await db
    .delete(savedContentItems)
    .where(
      and(
        eq(savedContentItems.userId, userId),
        eq(savedContentItems.contentItemId, contentItemId),
      ),
    )
    .returning({ contentItemId: savedContentItems.contentItemId });
  return { removed: removed.length > 0 };
}

export async function isArticleSaved(
  input: SaveArticleInput,
): Promise<boolean> {
  const { userId, contentItemId } = parseInput(saveArticleSchema, input);
  return (await savedArticleAt(userId, contentItemId)) !== null;
}

export async function listSavedArticles(
  input: ListLibraryInput,
): Promise<LibraryPage<SavedArticleProjection>> {
  const { userId, limit, offset } = parseInput(listSchema, input);
  const where = eq(savedContentItems.userId, userId);

  const [rows, [total]] = await Promise.all([
    db
      .select({
        contentItemId: savedContentItems.contentItemId,
        title: contentItems.title,
        canonicalUrl: contentItems.canonicalUrl,
        category: contentItems.category,
        publisherName: resolvedPublisherName,
        publisherDomain: resolvedPublisherDomain,
        publishedAt: contentItems.publishedAt,
        collectedAt: contentItems.collectedAt,
        storyId: storyClusterItems.storyClusterId,
        storyTitle: storyClusters.title,
        savedAt: savedContentItems.savedAt,
      })
      .from(savedContentItems)
      .innerJoin(
        contentItems,
        eq(contentItems.id, savedContentItems.contentItemId),
      )
      .innerJoin(
        sourceEndpoints,
        eq(sourceEndpoints.id, contentItems.endpointId),
      )
      .innerJoin(entities, eq(entities.id, sourceEndpoints.ownerEntityId))
      .leftJoin(
        storyClusterItems,
        eq(storyClusterItems.contentItemId, contentItems.id),
      )
      .leftJoin(
        storyClusters,
        eq(storyClusters.id, storyClusterItems.storyClusterId),
      )
      .where(where)
      .orderBy(
        desc(savedContentItems.savedAt),
        desc(savedContentItems.contentItemId),
      )
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(savedContentItems).where(where),
  ]);

  return { total: Number(total.value), limit, offset, items: rows };
}

const storyArticleCount = sql<number>`(
  select count(*)::int
  from ${storyClusterItems}
  where ${storyClusterItems.storyClusterId} = ${storyClusters.id}
)`;

export async function saveStory(input: SaveStoryInput): Promise<SaveResult> {
  const { userId, storyClusterId } = parseInput(saveStorySchema, input);
  const existing = await savedStoryAt(userId, storyClusterId);
  if (existing) return { created: false, savedAt: existing };

  const [story] = await db
    .select({ id: storyClusters.id })
    .from(storyClusters)
    .where(eq(storyClusters.id, storyClusterId))
    .limit(1);
  if (!story) {
    throw new LibraryError(
      "story_not_found",
      `Story ${storyClusterId} does not exist.`,
    );
  }

  const [inserted] = await db
    .insert(savedStories)
    .values({ userId, storyClusterId })
    .onConflictDoNothing()
    .returning({ savedAt: savedStories.savedAt });
  if (inserted) return { created: true, savedAt: inserted.savedAt };

  const raced = await savedStoryAt(userId, storyClusterId);
  if (!raced) {
    throw new LibraryError(
      "story_not_found",
      `Story ${storyClusterId} could not be saved.`,
    );
  }
  return { created: false, savedAt: raced };
}

export async function removeStory(
  input: SaveStoryInput,
): Promise<RemoveResult> {
  const { userId, storyClusterId } = parseInput(saveStorySchema, input);
  const removed = await db
    .delete(savedStories)
    .where(
      and(
        eq(savedStories.userId, userId),
        eq(savedStories.storyClusterId, storyClusterId),
      ),
    )
    .returning({ storyClusterId: savedStories.storyClusterId });
  return { removed: removed.length > 0 };
}

export async function isStorySaved(input: SaveStoryInput): Promise<boolean> {
  const { userId, storyClusterId } = parseInput(saveStorySchema, input);
  return (await savedStoryAt(userId, storyClusterId)) !== null;
}

export async function listSavedStories(
  input: ListLibraryInput,
): Promise<LibraryPage<SavedStoryProjection>> {
  const { userId, limit, offset } = parseInput(listSchema, input);
  const where = eq(savedStories.userId, userId);

  const [rows, [total]] = await Promise.all([
    db
      .select({
        storyClusterId: savedStories.storyClusterId,
        title: storyClusters.title,
        summary: storyClusters.summary,
        startedAt: storyClusters.startedAt,
        endedAt: storyClusters.endedAt,
        articleCount: storyArticleCount,
        savedAt: savedStories.savedAt,
      })
      .from(savedStories)
      .innerJoin(
        storyClusters,
        eq(storyClusters.id, savedStories.storyClusterId),
      )
      .where(where)
      .orderBy(desc(savedStories.savedAt), desc(savedStories.storyClusterId))
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(savedStories).where(where),
  ]);

  return {
    total: Number(total.value),
    limit,
    offset,
    items: rows.map((row) => ({
      ...row,
      articleCount: Number(row.articleCount),
    })),
  };
}

async function followedCategoryAt(
  userId: string,
  normalized: string,
): Promise<{ category: string; followedAt: Date } | null> {
  const [row] = await db
    .select({
      category: followedCategories.category,
      followedAt: followedCategories.followedAt,
    })
    .from(followedCategories)
    .where(
      and(
        eq(followedCategories.userId, userId),
        sql`lower(${followedCategories.category}) = lower(${normalized})`,
      ),
    )
    .limit(1);
  return row ?? null;
}

async function followedPublisherAt(
  userId: string,
  normalized: string,
): Promise<{ publisherName: string; followedAt: Date } | null> {
  const [row] = await db
    .select({
      publisherName: followedPublishers.publisherName,
      followedAt: followedPublishers.followedAt,
    })
    .from(followedPublishers)
    .where(
      and(
        eq(followedPublishers.userId, userId),
        sql`lower(${followedPublishers.publisherName}) = lower(${normalized})`,
      ),
    )
    .limit(1);
  return row ?? null;
}

export async function followCategory(
  input: FollowCategoryInput,
): Promise<FollowResult> {
  const { userId, category } = parseInput(followCategorySchema, input);
  const normalized = normalizeLibraryLabel(category);
  const existing = await followedCategoryAt(userId, normalized);
  if (existing) {
    return {
      created: false,
      followedAt: existing.followedAt,
      value: existing.category,
    };
  }

  const [inserted] = await db
    .insert(followedCategories)
    .values({ userId, category: normalized })
    .onConflictDoNothing()
    .returning({
      category: followedCategories.category,
      followedAt: followedCategories.followedAt,
    });
  if (inserted) {
    return {
      created: true,
      followedAt: inserted.followedAt,
      value: inserted.category,
    };
  }

  const raced = await followedCategoryAt(userId, normalized);
  if (!raced) {
    throw new LibraryError("invalid_input", "Category could not be followed.");
  }
  return {
    created: false,
    followedAt: raced.followedAt,
    value: raced.category,
  };
}

export async function unfollowCategory(
  input: FollowCategoryInput,
): Promise<RemoveResult> {
  const { userId, category } = parseInput(followCategorySchema, input);
  const normalized = normalizeLibraryLabel(category);
  const removed = await db
    .delete(followedCategories)
    .where(
      and(
        eq(followedCategories.userId, userId),
        sql`lower(${followedCategories.category}) = lower(${normalized})`,
      ),
    )
    .returning({ category: followedCategories.category });
  return { removed: removed.length > 0 };
}

const matchingCategoryArticles = sql<number>`(
  select count(*)::int
  from content_items ci
  where ci.category is not null
    and lower(ci.category) = lower(followed_categories.category)
)`;

export async function listFollowedCategories(
  input: ListLibraryInput,
): Promise<LibraryPage<FollowedCategoryProjection>> {
  const { userId, limit, offset } = parseInput(listSchema, input);
  const where = eq(followedCategories.userId, userId);

  const [rows, [total]] = await Promise.all([
    db
      .select({
        category: followedCategories.category,
        followedAt: followedCategories.followedAt,
        matchingArticleCount: matchingCategoryArticles,
      })
      .from(followedCategories)
      .where(where)
      .orderBy(
        desc(followedCategories.followedAt),
        asc(followedCategories.category),
      )
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(followedCategories).where(where),
  ]);

  return {
    total: Number(total.value),
    limit,
    offset,
    items: rows.map((row) => ({
      ...row,
      matchingArticleCount: Number(row.matchingArticleCount),
    })),
  };
}

export async function followPublisher(
  input: FollowPublisherInput,
): Promise<FollowResult> {
  const { userId, publisherName } = parseInput(followPublisherSchema, input);
  const normalized = normalizeLibraryLabel(publisherName);
  const existing = await followedPublisherAt(userId, normalized);
  if (existing) {
    return {
      created: false,
      followedAt: existing.followedAt,
      value: existing.publisherName,
    };
  }

  const [inserted] = await db
    .insert(followedPublishers)
    .values({ userId, publisherName: normalized })
    .onConflictDoNothing()
    .returning({
      publisherName: followedPublishers.publisherName,
      followedAt: followedPublishers.followedAt,
    });
  if (inserted) {
    return {
      created: true,
      followedAt: inserted.followedAt,
      value: inserted.publisherName,
    };
  }

  const raced = await followedPublisherAt(userId, normalized);
  if (!raced) {
    throw new LibraryError("invalid_input", "Publisher could not be followed.");
  }
  return {
    created: false,
    followedAt: raced.followedAt,
    value: raced.publisherName,
  };
}

export async function unfollowPublisher(
  input: FollowPublisherInput,
): Promise<RemoveResult> {
  const { userId, publisherName } = parseInput(followPublisherSchema, input);
  const normalized = normalizeLibraryLabel(publisherName);
  const removed = await db
    .delete(followedPublishers)
    .where(
      and(
        eq(followedPublishers.userId, userId),
        sql`lower(${followedPublishers.publisherName}) = lower(${normalized})`,
      ),
    )
    .returning({ publisherName: followedPublishers.publisherName });
  return { removed: removed.length > 0 };
}

/**
 * Mirrors the reader attribution rule: the earliest provider observation's
 * publisher name, falling back to the collection endpoint owner entity.
 */
const matchingPublisherArticles = sql<number>`(
  select count(*)::int
  from content_items ci
  join source_endpoints se on se.id = ci.endpoint_id
  join entities e on e.id = se.owner_entity_id
  where lower(coalesce(
    (
      select p.publisher_name
      from provider_article_provenance p
      where p.content_item_id = ci.id
      order by p.fetched_at asc, p.id asc
      limit 1
    ),
    e.canonical_name
  )) = lower(followed_publishers.publisher_name)
)`;

export async function listFollowedPublishers(
  input: ListLibraryInput,
): Promise<LibraryPage<FollowedPublisherProjection>> {
  const { userId, limit, offset } = parseInput(listSchema, input);
  const where = eq(followedPublishers.userId, userId);

  const [rows, [total]] = await Promise.all([
    db
      .select({
        publisherName: followedPublishers.publisherName,
        followedAt: followedPublishers.followedAt,
        matchingArticleCount: matchingPublisherArticles,
      })
      .from(followedPublishers)
      .where(where)
      .orderBy(
        desc(followedPublishers.followedAt),
        asc(followedPublishers.publisherName),
      )
      .limit(limit)
      .offset(offset),
    db.select({ value: count() }).from(followedPublishers).where(where),
  ]);

  return {
    total: Number(total.value),
    limit,
    offset,
    items: rows.map((row) => ({
      ...row,
      matchingArticleCount: Number(row.matchingArticleCount),
    })),
  };
}

export async function getLibrarySummary(
  userId: string,
  options: { latestLimit?: number } = {},
): Promise<LibrarySummary> {
  const parsed = parseInput(summarySchema, {
    userId,
    latestLimit: options.latestLimit,
  });
  const parsedUserId = parsed.userId;
  const latestLimit = parsed.latestLimit;

  const [articles, stories, categories, publishers] = await Promise.all([
    db
      .select({ value: count() })
      .from(savedContentItems)
      .where(eq(savedContentItems.userId, parsedUserId)),
    db
      .select({ value: count() })
      .from(savedStories)
      .where(eq(savedStories.userId, parsedUserId)),
    db
      .select({ value: count() })
      .from(followedCategories)
      .where(eq(followedCategories.userId, parsedUserId)),
    db
      .select({ value: count() })
      .from(followedPublishers)
      .where(eq(followedPublishers.userId, parsedUserId)),
  ]);

  const [latestSavedArticles, latestSavedStories] = await Promise.all([
    listSavedArticles({ userId: parsedUserId, limit: latestLimit }),
    listSavedStories({ userId: parsedUserId, limit: latestLimit }),
  ]);

  return {
    savedArticles: Number(articles[0].value),
    savedStories: Number(stories[0].value),
    followedCategories: Number(categories[0].value),
    followedPublishers: Number(publishers[0].value),
    latestSavedArticles: latestSavedArticles.items,
    latestSavedStories: latestSavedStories.items,
  };
}
