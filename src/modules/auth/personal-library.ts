import { z } from "zod";
import {
  followCategory,
  followPublisher,
  getLibrarySummary,
  listFollowedCategories,
  listFollowedPublishers,
  listSavedArticles,
  listSavedStories,
  removeArticle,
  removeStory,
  saveArticle,
  saveStory,
  unfollowCategory,
  unfollowPublisher,
} from "@/modules/library/library";

/**
 * Session-scoped personal library for the reader account.
 *
 * Delegates to Core's `src/modules/library/library.ts`, which owns the
 * append-only saved/followed tables and enforces case-insensitive dedupe.
 *
 * Every statement is scoped by `user_id` taken from the session, never from the
 * request body, so one account cannot read or change another account's rows.
 * Saved item ids are opaque UUIDs: if the underlying article or story is later
 * removed, the saved entry remains visible with null metadata.
 */

/** Category labels are feed-supplied bounded strings, not entity references. */
export const libraryCategorySchema = z
  .string()
  .trim()
  .min(1)
  .max(200)
  .regex(
    /^[^\u0000-\u001f\u007f]+$/,
    "Category must not contain control characters",
  );

/** Publisher names are bounded display strings; ownership is never inferred. */
export const libraryPublisherSchema = z
  .string()
  .trim()
  .min(1)
  .max(300)
  .regex(
    /^[^\u0000-\u001f\u007f]+$/,
    "Publisher name must not contain control characters",
  );

export const libraryCategoryBodySchema = z
  .object({ category: libraryCategorySchema })
  .strict();

export const libraryPublisherBodySchema = z
  .object({ publisherName: libraryPublisherSchema })
  .strict();

export type LibraryArticle = {
  contentItemId: string;
  title: string;
  publisherName: string;
  publishedAt: string | null;
  savedAt: string;
  storyId: string | null;
};

export type LibraryStory = {
  storyClusterId: string;
  title: string;
  publisherCount: number;
  savedAt: string;
};

export type LibraryFollow = {
  value: string;
  followedAt: string;
  matchingArticles: number;
};

export type LibraryOverview = {
  articles: LibraryArticle[];
  stories: LibraryStory[];
  categories: LibraryFollow[];
  publishers: LibraryFollow[];
  summary: {
    articleCount: number;
    storyCount: number;
    categoryCount: number;
    publisherCount: number;
  };
};

/**
 * Raised when the library storage cannot be reached. Retained for the shared
 * route error mapping.
 */
export class PersonalLibraryUnavailableError extends Error {
  constructor() {
    super("The personal library storage is not available in this environment");
    this.name = "PersonalLibraryUnavailableError";
  }
}

const overviewLimit = 25;

function isUndefinedTable(error: unknown): boolean {
  return (
    typeof error === "object" &&
    error !== null &&
    "code" in error &&
    (error as { code?: unknown }).code === "42P01"
  );
}

async function withLibraryStorage<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work();
  } catch (error) {
    if (isUndefinedTable(error)) throw new PersonalLibraryUnavailableError();
    throw error;
  }
}

/**
 * Reads the session user's personal library through Core's library service.
 * Every call is scoped by `userId` from the session, never the request body.
 */
export async function getPersonalLibrary(
  userId: string,
): Promise<LibraryOverview> {
  return withLibraryStorage(async () => {
    const [articles, stories, categories, publishers, summary] =
      await Promise.all([
        listSavedArticles({ userId, limit: overviewLimit }),
        listSavedStories({ userId, limit: overviewLimit }),
        listFollowedCategories({ userId, limit: overviewLimit }),
        listFollowedPublishers({ userId, limit: overviewLimit }),
        getLibrarySummary(userId),
      ]);
    return {
      articles: articles.items.map((item) => ({
        contentItemId: item.contentItemId,
        title: item.title,
        publisherName: item.publisherName,
        publishedAt: item.publishedAt?.toISOString() ?? null,
        savedAt: item.savedAt.toISOString(),
        storyId: item.storyId,
      })),
      stories: stories.items.map((item) => ({
        storyClusterId: item.storyClusterId,
        title: item.title,
        publisherCount: item.articleCount,
        savedAt: item.savedAt.toISOString(),
      })),
      categories: categories.items.map((item) => ({
        value: item.category,
        followedAt: item.followedAt.toISOString(),
        matchingArticles: item.matchingArticleCount,
      })),
      publishers: publishers.items.map((item) => ({
        value: item.publisherName,
        followedAt: item.followedAt.toISOString(),
        matchingArticles: item.matchingArticleCount,
      })),
      summary: {
        articleCount: summary.savedArticles,
        storyCount: summary.savedStories,
        categoryCount: summary.followedCategories,
        publisherCount: summary.followedPublishers,
      },
    };
  });
}

export async function saveLibraryArticle(
  userId: string,
  contentItemId: string,
) {
  const result = await saveArticle({ userId, contentItemId });
  return {
    contentItemId,
    saved: true,
    created: result.created,
    savedAt: result.savedAt.toISOString(),
  };
}

export async function removeLibraryArticle(
  userId: string,
  contentItemId: string,
) {
  const result = await removeArticle({ userId, contentItemId });
  return { contentItemId, saved: false, removed: result.removed };
}

export async function saveLibraryStory(userId: string, storyClusterId: string) {
  const result = await saveStory({ userId, storyClusterId });
  return {
    storyClusterId,
    saved: true,
    created: result.created,
    savedAt: result.savedAt.toISOString(),
  };
}

export async function removeLibraryStory(
  userId: string,
  storyClusterId: string,
) {
  const result = await removeStory({ userId, storyClusterId });
  return { storyClusterId, saved: false, removed: result.removed };
}

export async function followLibraryCategory(userId: string, category: string) {
  const result = await followCategory({ userId, category });
  return {
    category: result.value,
    followed: true,
    created: result.created,
    followedAt: result.followedAt.toISOString(),
  };
}

export async function unfollowLibraryCategory(
  userId: string,
  category: string,
) {
  const result = await unfollowCategory({ userId, category });
  return { category, followed: false, removed: result.removed };
}

export async function followLibraryPublisher(
  userId: string,
  publisherName: string,
) {
  const result = await followPublisher({ userId, publisherName });
  return {
    publisherName: result.value,
    followed: true,
    created: result.created,
    followedAt: result.followedAt.toISOString(),
  };
}

export async function unfollowLibraryPublisher(
  userId: string,
  publisherName: string,
) {
  const result = await unfollowPublisher({ userId, publisherName });
  return { publisherName, followed: false, removed: result.removed };
}
