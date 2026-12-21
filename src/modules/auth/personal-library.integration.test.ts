import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { eq, inArray, like, or } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { GET as getLibrary } from "@/app/api/account/library/route";
import {
  DELETE as removeArticle,
  POST as saveArticle,
} from "@/app/api/account/library/articles/[contentItemId]/route";
import {
  DELETE as removeStory,
  POST as saveStory,
} from "@/app/api/account/library/stories/[storyClusterId]/route";
import {
  DELETE as unfollowCategory,
  POST as followCategory,
} from "@/app/api/account/library/categories/route";
import {
  DELETE as unfollowPublisher,
  POST as followPublisher,
} from "@/app/api/account/library/publishers/route";
import { hashPassword } from "@/modules/auth/password";
import {
  createSessionToken,
  hashToken,
  SESSION_COOKIE,
} from "@/modules/auth/session";
import {
  auditEvents,
  contentItems,
  entities,
  ingestionRateLimitWindows,
  sessions,
  sourceEndpoints,
  storyClusters,
  users,
} from "@/server/db/schema";
import * as schema from "@/server/db/schema";

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 2 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

/**
 * FALLBACK: Core's library migration is not in this workspace. When the
 * disposable test database lacks the documented tables, this suite creates
 * them for the run and drops them again. Once Core's migration exists they are
 * reused untouched.
 */
let createdFallbackTables = false;

beforeAll(async () => {
  if (!client) return;
  const [existing] = await client<
    { saved: string | null; follows: string | null }[]
  >`
    select
      to_regclass('public.library_saved_items')::text as saved,
      to_regclass('public.library_follows')::text as follows
  `;
  if (!existing.saved) {
    await client`
      create table library_saved_items (
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null references users(id) on delete cascade,
        item_type text not null check (item_type in ('article', 'story')),
        item_id uuid not null,
        created_at timestamptz not null default now(),
        unique (user_id, item_type, item_id)
      )
    `;
    createdFallbackTables = true;
  }
  if (!existing.follows) {
    await client`
      create table library_follows (
        id uuid primary key default gen_random_uuid(),
        user_id uuid not null references users(id) on delete cascade,
        follow_type text not null check (follow_type in ('category', 'publisher')),
        follow_value text not null,
        created_at timestamptz not null default now(),
        unique (user_id, follow_type, follow_value)
      )
    `;
    createdFallbackTables = true;
  }
});

afterAll(async () => {
  if (client && createdFallbackTables) {
    await client`drop table if exists library_follows`;
    await client`drop table if exists library_saved_items`;
  }
  await client?.end();
});

type LibraryBody = {
  articles: {
    contentItemId: string;
    title: string | null;
    publisherName: string | null;
  }[];
  stories: { storyClusterId: string; title: string | null }[];
  categories: { value: string }[];
  publishers: { value: string }[];
  summary: {
    articleCount: number;
    storyCount: number;
    categoryCount: number;
    publisherCount: number;
  };
};

function request(
  url: string,
  method: string,
  options: { token?: string; body?: unknown } = {},
): Request {
  const headers: Record<string, string> = {
    host: "localhost",
    origin: "http://localhost",
    ...(options.token
      ? { cookie: `${SESSION_COOKIE}=${encodeURIComponent(options.token)}` }
      : {}),
    ...(options.body === undefined
      ? {}
      : { "content-type": "application/json" }),
  };
  return new Request(url, {
    method,
    headers,
    body: options.body === undefined ? undefined : JSON.stringify(options.body),
  });
}

function articleContext(contentItemId: string) {
  return { params: Promise.resolve({ contentItemId }) };
}

function storyContext(storyClusterId: string) {
  return { params: Promise.resolve({ storyClusterId }) };
}

async function readLibrary(response: Response): Promise<LibraryBody> {
  expect(response.status).toBe(200);
  return (await response.json()) as LibraryBody;
}

async function createSyntheticUser(): Promise<{ id: string; token: string }> {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const credentials = await hashPassword("long-secure-password");
  const [user] = await testDb
    .insert(users)
    .values({
      email: `library-test-${randomUUID()}@example.test`,
      displayName: "Synthetic library user",
      passwordHash: credentials.hash,
      passwordSalt: credentials.salt,
      role: "read_only",
    })
    .returning({ id: users.id });
  const token = createSessionToken();
  await testDb.insert(sessions).values({
    tokenHash: hashToken(token),
    userId: user.id,
    expiresAt: new Date(Date.now() + 60 * 60 * 1000),
  });
  return { id: user.id, token };
}

async function createSyntheticArticle(): Promise<{
  contentItemId: string;
  endpointId: string;
  entityId: string;
  publisherName: string;
}> {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  const publisherName = `Library Test Publisher ${randomUUID()}`;
  const [entity] = await testDb
    .insert(entities)
    .values({ entityType: "publisher", canonicalName: publisherName })
    .returning({ id: entities.id });
  const [endpoint] = await testDb
    .insert(sourceEndpoints)
    .values({
      ownerEntityId: entity.id,
      platform: "rss",
      endpointType: "rss",
      url: `https://example.test/${randomUUID()}/feed.xml`,
    })
    .returning({ id: sourceEndpoints.id });
  const [item] = await testDb
    .insert(contentItems)
    .values({
      endpointId: endpoint.id,
      canonicalUrl: `https://example.test/${randomUUID()}/article`,
      title: "Synthetic library article",
      fingerprint: randomUUID().replaceAll("-", ""),
      extractionVersion: "test-v1",
      category: "Synthetic",
    })
    .returning({ id: contentItems.id });
  return {
    contentItemId: item.id,
    endpointId: endpoint.id,
    entityId: entity.id,
    publisherName,
  };
}

async function cleanupArticle(article: {
  contentItemId: string;
  endpointId: string;
  entityId: string;
}) {
  if (!testDb) return;
  await testDb
    .delete(contentItems)
    .where(eq(contentItems.id, article.contentItemId));
  await testDb
    .delete(sourceEndpoints)
    .where(eq(sourceEndpoints.id, article.endpointId));
  await testDb.delete(entities).where(eq(entities.id, article.entityId));
}

async function cleanupUsers(userIds: string[]) {
  if (!testDb || userIds.length === 0) return;
  await testDb
    .delete(auditEvents)
    .where(
      or(
        inArray(auditEvents.actorUserId, userIds),
        inArray(auditEvents.targetId, userIds),
      ),
    );
  await testDb.delete(sessions).where(inArray(sessions.userId, userIds));
  await testDb
    .delete(ingestionRateLimitWindows)
    .where(
      or(
        ...userIds.map((id) =>
          like(ingestionRateLimitWindows.bucketKey, `%${id}%`),
        ),
      ),
    );
  // Library rows cascade from the user row.
  await testDb.delete(users).where(inArray(users.id, userIds));
}

integrationDescribe("personal library API", () => {
  it("saves, lists, deduplicates, and removes articles and stories", async () => {
    if (!testDb) throw new Error("TEST_DATABASE_URL is required");
    const user = await createSyntheticUser();
    const article = await createSyntheticArticle();
    const [story] = await testDb
      .insert(storyClusters)
      .values({ title: "Synthetic library story", status: "draft" })
      .returning({ id: storyClusters.id });
    try {
      const empty = await readLibrary(
        await getLibrary(
          request("http://localhost/api/account/library", "GET", {
            token: user.token,
          }),
        ),
      );
      expect(empty.summary).toEqual({
        articleCount: 0,
        storyCount: 0,
        categoryCount: 0,
        publisherCount: 0,
      });

      const saved = await saveArticle(
        request(
          `http://localhost/api/account/library/articles/${article.contentItemId}`,
          "POST",
          { token: user.token },
        ),
        articleContext(article.contentItemId),
      );
      expect(saved.status).toBe(200);
      expect((await saved.json()) as unknown).toMatchObject({
        data: {
          contentItemId: article.contentItemId,
          saved: true,
          created: true,
        },
      });

      const duplicate = await saveArticle(
        request(
          `http://localhost/api/account/library/articles/${article.contentItemId}`,
          "POST",
          { token: user.token },
        ),
        articleContext(article.contentItemId),
      );
      expect((await duplicate.json()) as unknown).toMatchObject({
        data: { created: false },
      });

      const savedStory = await saveStory(
        request(
          `http://localhost/api/account/library/stories/${story.id}`,
          "POST",
          { token: user.token },
        ),
        storyContext(story.id),
      );
      expect(savedStory.status).toBe(200);

      const listed = await readLibrary(
        await getLibrary(
          request("http://localhost/api/account/library", "GET", {
            token: user.token,
          }),
        ),
      );
      expect(listed.articles).toHaveLength(1);
      expect(listed.articles[0]).toMatchObject({
        contentItemId: article.contentItemId,
        title: "Synthetic library article",
        publisherName: article.publisherName,
      });
      expect(listed.stories).toHaveLength(1);
      expect(listed.summary).toMatchObject({
        articleCount: 1,
        storyCount: 1,
      });

      const removed = await removeArticle(
        request(
          `http://localhost/api/account/library/articles/${article.contentItemId}`,
          "DELETE",
          { token: user.token },
        ),
        articleContext(article.contentItemId),
      );
      expect((await removed.json()) as unknown).toMatchObject({
        data: { removed: true },
      });
      const removedStory = await removeStory(
        request(
          `http://localhost/api/account/library/stories/${story.id}`,
          "DELETE",
          { token: user.token },
        ),
        storyContext(story.id),
      );
      expect((await removedStory.json()) as unknown).toMatchObject({
        data: { removed: true },
      });

      const afterRemoval = await readLibrary(
        await getLibrary(
          request("http://localhost/api/account/library", "GET", {
            token: user.token,
          }),
        ),
      );
      expect(afterRemoval.summary.articleCount).toBe(0);
      expect(afterRemoval.summary.storyCount).toBe(0);
    } finally {
      await testDb.delete(storyClusters).where(eq(storyClusters.id, story.id));
      await cleanupArticle(article);
      await cleanupUsers([user.id]);
    }
  });

  it("follows and unfollows categories and publishers idempotently", async () => {
    const user = await createSyntheticUser();
    try {
      const category = "Synthetic Category";
      const publisher = "Synthetic Publisher";
      for (let attempt = 0; attempt < 2; attempt += 1) {
        const followed = await followCategory(
          request("http://localhost/api/account/library/categories", "POST", {
            token: user.token,
            body: { category },
          }),
        );
        expect(followed.status).toBe(200);
        expect((await followed.json()) as unknown).toMatchObject({
          data: { category, followed: true, created: attempt === 0 },
        });
        await followPublisher(
          request("http://localhost/api/account/library/publishers", "POST", {
            token: user.token,
            body: { publisherName: publisher },
          }),
        );
      }

      const listed = await readLibrary(
        await getLibrary(
          request("http://localhost/api/account/library", "GET", {
            token: user.token,
          }),
        ),
      );
      expect(listed.categories.map((entry) => entry.value)).toEqual([category]);
      expect(listed.publishers.map((entry) => entry.value)).toEqual([
        publisher,
      ]);

      const unfollowed = await unfollowCategory(
        request("http://localhost/api/account/library/categories", "DELETE", {
          token: user.token,
          body: { category },
        }),
      );
      expect((await unfollowed.json()) as unknown).toMatchObject({
        data: { removed: true },
      });
      await unfollowPublisher(
        request("http://localhost/api/account/library/publishers", "DELETE", {
          token: user.token,
          body: { publisherName: publisher },
        }),
      );
      const after = await readLibrary(
        await getLibrary(
          request("http://localhost/api/account/library", "GET", {
            token: user.token,
          }),
        ),
      );
      expect(after.summary.categoryCount).toBe(0);
      expect(after.summary.publisherCount).toBe(0);
    } finally {
      await cleanupUsers([user.id]);
    }
  });

  it("never lets one account see or delete another account's library rows", async () => {
    const userA = await createSyntheticUser();
    const userB = await createSyntheticUser();
    const article = await createSyntheticArticle();
    const category = "Shared Looking Category";
    try {
      await saveArticle(
        request(
          `http://localhost/api/account/library/articles/${article.contentItemId}`,
          "POST",
          { token: userA.token },
        ),
        articleContext(article.contentItemId),
      );
      await followCategory(
        request("http://localhost/api/account/library/categories", "POST", {
          token: userA.token,
          body: { category },
        }),
      );

      const seenByB = await readLibrary(
        await getLibrary(
          request("http://localhost/api/account/library", "GET", {
            token: userB.token,
          }),
        ),
      );
      expect(seenByB.articles).toEqual([]);
      expect(seenByB.categories).toEqual([]);

      const deleteByB = await removeArticle(
        request(
          `http://localhost/api/account/library/articles/${article.contentItemId}`,
          "DELETE",
          { token: userB.token },
        ),
        articleContext(article.contentItemId),
      );
      expect((await deleteByB.json()) as unknown).toMatchObject({
        data: { removed: false },
      });
      await unfollowCategory(
        request("http://localhost/api/account/library/categories", "DELETE", {
          token: userB.token,
          body: { category },
        }),
      );

      const stillOwnedByA = await readLibrary(
        await getLibrary(
          request("http://localhost/api/account/library", "GET", {
            token: userA.token,
          }),
        ),
      );
      expect(stillOwnedByA.articles).toHaveLength(1);
      expect(stillOwnedByA.categories).toHaveLength(1);
    } finally {
      await cleanupArticle(article);
      await cleanupUsers([userA.id, userB.id]);
    }
  });

  it("rejects unauthenticated and malformed requests", async () => {
    const unauthenticatedRead = await getLibrary(
      request("http://localhost/api/account/library", "GET"),
    );
    expect(unauthenticatedRead.status).toBe(401);

    const unauthenticatedWrite = await saveArticle(
      request(
        `http://localhost/api/account/library/articles/${randomUUID()}`,
        "POST",
      ),
      articleContext(randomUUID()),
    );
    expect(unauthenticatedWrite.status).toBe(401);

    const user = await createSyntheticUser();
    try {
      const invalidUuid = await saveArticle(
        request(
          "http://localhost/api/account/library/articles/not-a-uuid",
          "POST",
          {
            token: user.token,
          },
        ),
        articleContext("not-a-uuid"),
      );
      expect(invalidUuid.status).toBe(400);

      const invalidCategory = await followCategory(
        request("http://localhost/api/account/library/categories", "POST", {
          token: user.token,
          body: { category: "" },
        }),
      );
      expect(invalidCategory.status).toBe(400);

      const oversizedPublisher = await followPublisher(
        request("http://localhost/api/account/library/publishers", "POST", {
          token: user.token,
          body: { publisherName: "x".repeat(301) },
        }),
      );
      expect(oversizedPublisher.status).toBe(400);
    } finally {
      await cleanupUsers([user.id]);
    }
  });
});
