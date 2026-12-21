import { z } from "zod";
import { readApiFailure, type ApiFailure } from "@/app/_lib/api-errors";

/**
 * Browser-side client for the reading-library contract. Payloads are treated
 * as untrusted: every field is bounded, and malformed entries are dropped
 * instead of being rendered.
 */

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

export type LibraryCategory = {
  category: string;
  followedAt: string;
  matchingArticles: number;
};

export type LibraryPublisher = {
  publisherName: string;
  followedAt: string;
  matchingArticles: number;
};

export type LibrarySummary = {
  articleCount: number;
  storyCount: number;
  categoryCount: number;
  publisherCount: number;
};

export type LibraryPayload = {
  articles: LibraryArticle[];
  stories: LibraryStory[];
  categories: LibraryCategory[];
  publishers: LibraryPublisher[];
  summary: LibrarySummary;
};

const text = (max: number) =>
  z
    .string()
    .min(1)
    .transform((value) => value.trim().slice(0, max))
    .refine((value) => value.length > 0);

const optionalText = (max: number) =>
  z
    .string()
    .nullish()
    .transform((value) => (value ? value.slice(0, max) : null));

const count = z.number().int().nonnegative().finite();

const articleSchema = z.object({
  contentItemId: text(64),
  title: text(400),
  publisherName: text(200),
  publishedAt: optionalText(40),
  savedAt: text(40),
  storyId: optionalText(64),
});

const storySchema = z.object({
  storyClusterId: text(64),
  title: text(400),
  publisherCount: count,
  savedAt: text(40),
});

const categorySchema = z.object({
  category: text(120),
  followedAt: text(40),
  matchingArticles: count,
});

const publisherSchema = z.object({
  publisherName: text(200),
  followedAt: text(40),
  matchingArticles: count,
});

const summarySchema = z.object({
  articleCount: count,
  storyCount: count,
  categoryCount: count,
  publisherCount: count,
});

const envelopeSchema = z.object({
  data: z.object({
    articles: z.array(z.unknown()).default([]),
    stories: z.array(z.unknown()).default([]),
    categories: z.array(z.unknown()).default([]),
    publishers: z.array(z.unknown()).default([]),
    summary: z.unknown().optional(),
  }),
});

function parseList<T>(items: unknown[], schema: z.ZodType<T>): T[] {
  return items.flatMap((item) => {
    const parsed = schema.safeParse(item);
    return parsed.success ? [parsed.data] : [];
  });
}

/** Validates the documented `{ data: library }` envelope before rendering it. */
export function parseLibrary(payload: unknown): LibraryPayload | null {
  const envelope = envelopeSchema.safeParse(payload);
  if (!envelope.success) return null;
  const data = envelope.data.data;
  const articles = parseList(data.articles, articleSchema);
  const stories = parseList(data.stories, storySchema);
  const categories = parseList(data.categories, categorySchema);
  const publishers = parseList(data.publishers, publisherSchema);
  const summary = summarySchema.safeParse(data.summary);
  return {
    articles,
    stories,
    categories,
    publishers,
    summary: summary.success
      ? summary.data
      : {
          articleCount: articles.length,
          storyCount: stories.length,
          categoryCount: categories.length,
          publisherCount: publishers.length,
        },
  };
}

export type LibraryEntry =
  | { kind: "articles"; contentItemId: string }
  | { kind: "stories"; storyClusterId: string }
  | { kind: "categories"; category: string }
  | { kind: "publishers"; publisherName: string };

export type FollowEntry =
  | { kind: "categories"; category: string }
  | { kind: "publishers"; publisherName: string };

export type LibraryReadResult =
  | { ok: true; data: LibraryPayload }
  | { ok: false; status: number; failure: ApiFailure };

export type LibraryMutationResult =
  { ok: true } | { ok: false; status: number; failure: ApiFailure };

const libraryPath = "/api/account/library";

function entryPath(entry: LibraryEntry): string {
  switch (entry.kind) {
    case "articles":
      return `${libraryPath}/articles/${encodeURIComponent(entry.contentItemId)}`;
    case "stories":
      return `${libraryPath}/stories/${encodeURIComponent(entry.storyClusterId)}`;
    case "categories":
    case "publishers":
      return `${libraryPath}/${entry.kind}`;
  }
}

function entryBody(entry: LibraryEntry): string | undefined {
  if (entry.kind === "categories") {
    return JSON.stringify({ category: entry.category });
  }
  if (entry.kind === "publishers") {
    return JSON.stringify({ publisherName: entry.publisherName });
  }
  return undefined;
}

function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === "AbortError";
}

export async function fetchLibrary(
  signal?: AbortSignal,
): Promise<LibraryReadResult> {
  try {
    const response = await fetch(libraryPath, {
      headers: { accept: "application/json" },
      signal,
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        failure: await readApiFailure(response),
      };
    }
    const data = parseLibrary(await response.json());
    if (!data) {
      return {
        ok: false,
        status: response.status,
        failure: {
          status: response.status,
          code: "invalid_payload",
          message: "The reading library returned an unexpected payload.",
        },
      };
    }
    return { ok: true, data };
  } catch (error) {
    if (isAbortError(error)) throw error;
    return {
      ok: false,
      status: 0,
      failure: {
        status: 0,
        code: "network_error",
        message: "The reading library could not be reached.",
      },
    };
  }
}

export async function mutateLibrary(
  entry: LibraryEntry,
  method: "POST" | "DELETE",
): Promise<LibraryMutationResult> {
  try {
    const body = entryBody(entry);
    const response = await fetch(entryPath(entry), {
      method,
      headers: {
        accept: "application/json",
        ...(body ? { "content-type": "application/json" } : {}),
      },
      ...(body ? { body } : {}),
    });
    if (!response.ok) {
      return {
        ok: false,
        status: response.status,
        failure: await readApiFailure(response),
      };
    }
    return { ok: true };
  } catch {
    return {
      ok: false,
      status: 0,
      failure: {
        status: 0,
        code: "network_error",
        message: "The reading library could not be reached.",
      },
    };
  }
}

export function isSaved(
  data: LibraryPayload,
  kind: "article" | "story",
  id: string,
): boolean {
  return kind === "article"
    ? data.articles.some((article) => article.contentItemId === id)
    : data.stories.some((story) => story.storyClusterId === id);
}

/** Optimistic removal. Unknown entries leave the payload unchanged. */
export function removeEntry(
  data: LibraryPayload,
  entry: LibraryEntry,
): LibraryPayload {
  switch (entry.kind) {
    case "articles": {
      const articles = data.articles.filter(
        (article) => article.contentItemId !== entry.contentItemId,
      );
      if (articles.length === data.articles.length) return data;
      return {
        ...data,
        articles,
        summary: {
          ...data.summary,
          articleCount: Math.max(0, data.summary.articleCount - 1),
        },
      };
    }
    case "stories": {
      const stories = data.stories.filter(
        (story) => story.storyClusterId !== entry.storyClusterId,
      );
      if (stories.length === data.stories.length) return data;
      return {
        ...data,
        stories,
        summary: {
          ...data.summary,
          storyCount: Math.max(0, data.summary.storyCount - 1),
        },
      };
    }
    case "categories": {
      const categories = data.categories.filter(
        (item) => item.category !== entry.category,
      );
      if (categories.length === data.categories.length) return data;
      return {
        ...data,
        categories,
        summary: {
          ...data.summary,
          categoryCount: Math.max(0, data.summary.categoryCount - 1),
        },
      };
    }
    case "publishers": {
      const publishers = data.publishers.filter(
        (item) => item.publisherName !== entry.publisherName,
      );
      if (publishers.length === data.publishers.length) return data;
      return {
        ...data,
        publishers,
        summary: {
          ...data.summary,
          publisherCount: Math.max(0, data.summary.publisherCount - 1),
        },
      };
    }
  }
}

/** Optimistic follow. A duplicate follow leaves the payload unchanged. */
export function addFollow(
  data: LibraryPayload,
  entry: FollowEntry,
  followedAt: string,
): LibraryPayload {
  if (entry.kind === "categories") {
    if (data.categories.some((item) => item.category === entry.category)) {
      return data;
    }
    return {
      ...data,
      categories: [
        ...data.categories,
        {
          category: entry.category,
          followedAt,
          matchingArticles: 0,
        },
      ],
      summary: {
        ...data.summary,
        categoryCount: data.summary.categoryCount + 1,
      },
    };
  }
  if (
    data.publishers.some((item) => item.publisherName === entry.publisherName)
  ) {
    return data;
  }
  return {
    ...data,
    publishers: [
      ...data.publishers,
      {
        publisherName: entry.publisherName,
        followedAt,
        matchingArticles: 0,
      },
    ],
    summary: {
      ...data.summary,
      publisherCount: data.summary.publisherCount + 1,
    },
  };
}

export type LibraryFailureText = { message: string; signIn: boolean };

export function describeLibraryFailure(
  status: number,
  failure: ApiFailure,
  action: "read" | "save" | "remove" | "follow",
): LibraryFailureText {
  if (status === 401) {
    return {
      message:
        action === "read"
          ? "Sign in to see your reading library."
          : "Your session has ended. Sign in again to change your library.",
      signIn: true,
    };
  }
  if (status === 403) {
    return {
      message: "This account is not allowed to use the reading library.",
      signIn: false,
    };
  }
  if (status === 404 || status === 405 || status === 501) {
    return {
      message:
        "The reading library service is not available in this deployment yet. Nothing was changed.",
      signIn: false,
    };
  }
  if (status === 429) {
    return {
      message: "Too many library requests. Wait a moment and try again.",
      signIn: false,
    };
  }
  if (status === 400) {
    return {
      message:
        failure.message ??
        "The reading library rejected that entry. Check the value and try again.",
      signIn: false,
    };
  }
  return {
    message:
      failure.message ??
      (status === 0
        ? "The reading library could not be reached. Nothing was changed."
        : "The reading library request failed. Nothing was changed."),
    signIn: false,
  };
}
