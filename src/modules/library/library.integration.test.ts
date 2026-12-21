import { randomUUID } from "node:crypto";
import postgres from "postgres";
import { count, eq, inArray } from "drizzle-orm";
import { drizzle } from "drizzle-orm/postgres-js";
import { describe, expect, it } from "vitest";
import * as schema from "@/server/db/schema";
import {
  contentItems,
  entities,
  followedCategories,
  followedPublishers,
  providerArticleProvenance,
  savedContentItems,
  savedStories,
  sourceEndpoints,
  storyClusterItems,
  storyClusters,
  users,
} from "@/server/db/schema";
import {
  LibraryError,
  followCategory,
  followPublisher,
  getLibrarySummary,
  isArticleSaved,
  isStorySaved,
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

const databaseUrl = process.env.TEST_DATABASE_URL;
const client = databaseUrl ? postgres(databaseUrl, { max: 4 }) : null;
const testDb = client ? drizzle(client, { schema }) : null;
const integrationDescribe = databaseUrl ? describe : describe.skip;

function requireDb() {
  if (!testDb) throw new Error("TEST_DATABASE_URL is required");
  return testDb;
}

class Fixture {
  readonly userIds: string[] = [];
  readonly entityIds: string[] = [];
  readonly endpointIds: string[] = [];
  readonly contentItemIds: string[] = [];
  readonly storyIds: string[] = [];
  readonly provenanceIds: string[] = [];

  async createUser(): Promise<string> {
    const db = requireDb();
    const suffix = randomUUID();
    const [user] = await db
      .insert(users)
      .values({
        email: `library-${suffix}@example.test`,
        displayName: `Library Test ${suffix}`,
        passwordHash: `hash-${suffix}`,
        passwordSalt: `salt-${suffix}`,
      })
      .returning({ id: users.id });
    this.userIds.push(user.id);
    return user.id;
  }

  async createPublisher(name: string): Promise<{
    entityId: string;
    endpointId: string;
    publisherName: string;
  }> {
    const db = requireDb();
    const suffix = randomUUID();
    const publisherName = `${name} ${suffix}`;
    const [entity] = await db
      .insert(entities)
      .values({ entityType: "publisher", canonicalName: publisherName })
      .returning({ id: entities.id });
    this.entityIds.push(entity.id);
    const [endpoint] = await db
      .insert(sourceEndpoints)
      .values({
        ownerEntityId: entity.id,
        platform: "web",
        endpointType: "rss_atom",
        url: `https://library-${suffix}.example/feed.xml`,
      })
      .returning({ id: sourceEndpoints.id });
    this.endpointIds.push(endpoint.id);
    return { entityId: entity.id, endpointId: endpoint.id, publisherName };
  }

  async createContentItem(
    endpointId: string,
    overrides: {
      title?: string;
      category?: string | null;
      publishedAt?: Date | null;
    } = {},
  ): Promise<string> {
    const db = requireDb();
    const suffix = randomUUID();
    const [item] = await db
      .insert(contentItems)
      .values({
        endpointId,
        canonicalUrl: `https://library-${suffix}.example/article`,
        title: overrides.title ?? `Library article ${suffix}`,
        fingerprint: `library-${suffix}`,
        extractionVersion: "library-test-v1",
        category: overrides.category ?? null,
        publishedAt: overrides.publishedAt ?? null,
      })
      .returning({ id: contentItems.id });
    this.contentItemIds.push(item.id);
    return item.id;
  }

  async createStory(title = `Library story ${randomUUID()}`): Promise<string> {
    const db = requireDb();
    const [story] = await db
      .insert(storyClusters)
      .values({ title, summary: "Synthetic story summary." })
      .returning({ id: storyClusters.id });
    this.storyIds.push(story.id);
    return story.id;
  }

  async attachToStory(
    storyClusterId: string,
    contentItemId: string,
  ): Promise<void> {
    const db = requireDb();
    await db.insert(storyClusterItems).values({
      storyClusterId,
      contentItemId,
      methodVersion: "library-test-v1",
      inclusionStatus: "included",
    });
  }

  async addProvenance(
    contentItemId: string,
    publisherName: string,
  ): Promise<void> {
    const db = requireDb();
    const suffix = randomUUID();
    const [row] = await db
      .insert(providerArticleProvenance)
      .values({
        providerKey: "library-test",
        providerArticleId: suffix,
        contentItemId,
        articleUrl: `https://provider-${suffix}.example/article`,
        publisherName,
        disposition: "accepted",
      })
      .returning({ id: providerArticleProvenance.id });
    this.provenanceIds.push(row.id);
  }

  async cleanup(): Promise<void> {
    const db = requireDb();
    if (this.userIds.length) {
      await db.delete(users).where(inArray(users.id, this.userIds));
    }
    if (this.provenanceIds.length) {
      await db
        .delete(providerArticleProvenance)
        .where(inArray(providerArticleProvenance.id, this.provenanceIds));
    }
    if (this.contentItemIds.length) {
      await db
        .delete(contentItems)
        .where(inArray(contentItems.id, this.contentItemIds));
    }
    if (this.storyIds.length) {
      await db
        .delete(storyClusters)
        .where(inArray(storyClusters.id, this.storyIds));
    }
    if (this.endpointIds.length) {
      await db
        .delete(sourceEndpoints)
        .where(inArray(sourceEndpoints.id, this.endpointIds));
    }
    if (this.entityIds.length) {
      await db.delete(entities).where(inArray(entities.id, this.entityIds));
    }
  }
}

async function withFixture<T>(run: (fixture: Fixture) => Promise<T>) {
  const fixture = new Fixture();
  try {
    return await run(fixture);
  } finally {
    await fixture.cleanup();
  }
}

integrationDescribe("reader library", () => {
  it("saves articles idempotently and projects title, publisher, dates, and story", async () => {
    await withFixture(async (fixture) => {
      const userId = await fixture.createUser();
      const { endpointId } = await fixture.createPublisher("Example News");
      const publishedAt = new Date("2026-05-01T08:00:00.000Z");
      const itemId = await fixture.createContentItem(endpointId, {
        title: "Ferry terminal reopens",
        category: "Metro",
        publishedAt,
      });
      const storyId = await fixture.createStory("Ferry terminal coverage");
      await fixture.attachToStory(storyId, itemId);

      const first = await saveArticle({ userId, contentItemId: itemId });
      expect(first.created).toBe(true);
      const second = await saveArticle({ userId, contentItemId: itemId });
      expect(second.created).toBe(false);
      expect(second.savedAt).toEqual(first.savedAt);
      expect(await isArticleSaved({ userId, contentItemId: itemId })).toBe(
        true,
      );

      const page = await listSavedArticles({ userId });
      expect(page.total).toBe(1);
      expect(page.limit).toBe(25);
      expect(page.items[0]).toMatchObject({
        contentItemId: itemId,
        title: "Ferry terminal reopens",
        category: "Metro",
        publisherName: expect.stringContaining("Example News"),
        publishedAt,
        storyId,
        storyTitle: "Ferry terminal coverage",
        savedAt: first.savedAt,
      });
      expect(page.items[0]?.collectedAt).toBeInstanceOf(Date);
      expect(page.items[0]?.canonicalUrl).toContain("library-");

      const storyFirst = await saveStory({ userId, storyClusterId: storyId });
      expect(storyFirst.created).toBe(true);
      const storySecond = await saveStory({ userId, storyClusterId: storyId });
      expect(storySecond.created).toBe(false);
      expect(storySecond.savedAt).toEqual(storyFirst.savedAt);
      const storyPage = await listSavedStories({ userId });
      expect(storyPage.items[0]).toMatchObject({
        storyClusterId: storyId,
        title: "Ferry terminal coverage",
        articleCount: 1,
        savedAt: storyFirst.savedAt,
      });
      expect(await removeStory({ userId, storyClusterId: storyId })).toEqual({
        removed: true,
      });
      expect(await removeStory({ userId, storyClusterId: storyId })).toEqual({
        removed: false,
      });
      expect(await removeArticle({ userId, contentItemId: itemId })).toEqual({
        removed: true,
      });
      expect(await removeArticle({ userId, contentItemId: itemId })).toEqual({
        removed: false,
      });
    });
  });

  it("isolates saved and followed records by user", async () => {
    await withFixture(async (fixture) => {
      const owner = await fixture.createUser();
      const other = await fixture.createUser();
      const { endpointId } = await fixture.createPublisher("Example News");
      const itemId = await fixture.createContentItem(endpointId);
      const storyId = await fixture.createStory();

      await saveArticle({ userId: owner, contentItemId: itemId });
      await saveStory({ userId: owner, storyClusterId: storyId });
      await followCategory({ userId: owner, category: "Metro" });
      await followPublisher({ userId: owner, publisherName: "Example News" });

      expect(
        await isArticleSaved({ userId: other, contentItemId: itemId }),
      ).toBe(false);
      expect(
        await isStorySaved({ userId: other, storyClusterId: storyId }),
      ).toBe(false);
      expect((await listSavedArticles({ userId: other })).total).toBe(0);
      expect((await listSavedStories({ userId: other })).total).toBe(0);
      expect((await listFollowedCategories({ userId: other })).total).toBe(0);
      expect((await listFollowedPublishers({ userId: other })).total).toBe(0);
      expect(
        await removeArticle({ userId: other, contentItemId: itemId }),
      ).toEqual({ removed: false });
      expect(
        await unfollowPublisher({
          userId: other,
          publisherName: "Example News",
        }),
      ).toEqual({ removed: false });

      const summary = await getLibrarySummary(other);
      expect(summary).toMatchObject({
        savedArticles: 0,
        savedStories: 0,
        followedCategories: 0,
        followedPublishers: 0,
        latestSavedArticles: [],
        latestSavedStories: [],
      });

      const otherSave = await saveArticle({
        userId: other,
        contentItemId: itemId,
      });
      expect(otherSave.created).toBe(true);
      expect((await listSavedArticles({ userId: owner })).total).toBe(1);
      expect((await listSavedArticles({ userId: other })).total).toBe(1);
    });
  });

  it("bounds and paginates lists", async () => {
    await withFixture(async (fixture) => {
      const userId = await fixture.createUser();
      const { endpointId } = await fixture.createPublisher("Example News");
      const itemIds: string[] = [];
      for (let index = 0; index < 3; index += 1) {
        itemIds.push(await fixture.createContentItem(endpointId));
      }
      for (const contentItemId of itemIds) {
        await saveArticle({ userId, contentItemId });
      }

      const firstPage = await listSavedArticles({
        userId,
        limit: 2,
        offset: 0,
      });
      const secondPage = await listSavedArticles({
        userId,
        limit: 2,
        offset: 2,
      });
      expect(firstPage.items).toHaveLength(2);
      expect(secondPage.items).toHaveLength(1);
      expect(firstPage.total).toBe(3);
      expect(secondPage.total).toBe(3);
      const listedIds = [...firstPage.items, ...secondPage.items].map(
        (item) => item.contentItemId,
      );
      expect(new Set(listedIds).size).toBe(3);
      expect((await listSavedArticles({ userId, limit: 100 })).limit).toBe(100);

      for (const limit of [0, 101, 1.5]) {
        await expect(
          listSavedArticles({ userId, limit }),
        ).rejects.toMatchObject({
          code: "invalid_input",
        });
      }
      await expect(
        listSavedArticles({ userId, offset: -1 }),
      ).rejects.toMatchObject({ code: "invalid_input" });
      await expect(
        listSavedArticles({ userId: "not-a-uuid" }),
      ).rejects.toBeInstanceOf(LibraryError);
    });
  });

  it("normalizes followed labels and dedupes case-insensitively", async () => {
    await withFixture(async (fixture) => {
      const userId = await fixture.createUser();

      const firstCategory = await followCategory({
        userId,
        category: "  Metro   Traffic ",
      });
      expect(firstCategory).toMatchObject({
        created: true,
        value: "Metro Traffic",
      });
      const secondCategory = await followCategory({
        userId,
        category: "metro traffic",
      });
      expect(secondCategory.created).toBe(false);
      expect(secondCategory.followedAt).toEqual(firstCategory.followedAt);
      expect((await listFollowedCategories({ userId })).total).toBe(1);

      const firstPublisher = await followPublisher({
        userId,
        publisherName: "  Example   News ",
      });
      expect(firstPublisher).toMatchObject({
        created: true,
        value: "Example News",
      });
      const secondPublisher = await followPublisher({
        userId,
        publisherName: "example news",
      });
      expect(secondPublisher.created).toBe(false);
      expect((await listFollowedPublishers({ userId })).total).toBe(1);

      await expect(
        followCategory({ userId, category: "   " }),
      ).rejects.toMatchObject({ code: "invalid_input" });
      await expect(
        followCategory({ userId, category: "x".repeat(201) }),
      ).rejects.toMatchObject({ code: "invalid_input" });
      await expect(
        followPublisher({ userId, publisherName: "x".repeat(301) }),
      ).rejects.toMatchObject({ code: "invalid_input" });

      expect(
        await unfollowCategory({ userId, category: "METRO TRAFFIC" }),
      ).toEqual({ removed: true });
      expect(
        await unfollowCategory({ userId, category: "Metro Traffic" }),
      ).toEqual({ removed: false });
    });
  });

  it("rejects unknown items and stories", async () => {
    await withFixture(async (fixture) => {
      const userId = await fixture.createUser();
      const missing = randomUUID();

      await expect(
        saveArticle({ userId, contentItemId: missing }),
      ).rejects.toMatchObject({ code: "content_item_not_found" });
      await expect(
        saveStory({ userId, storyClusterId: missing }),
      ).rejects.toMatchObject({ code: "story_not_found" });
    });
  });

  it("cleans up saved and followed rows by cascade", async () => {
    await withFixture(async (fixture) => {
      const db = requireDb();
      const userId = await fixture.createUser();
      const { endpointId } = await fixture.createPublisher("Example News");
      const itemId = await fixture.createContentItem(endpointId);
      const storyId = await fixture.createStory();
      await saveArticle({ userId, contentItemId: itemId });
      await saveStory({ userId, storyClusterId: storyId });
      await followCategory({ userId, category: "Metro" });
      await followPublisher({ userId, publisherName: "Example News" });

      await db.delete(users).where(eq(users.id, userId));
      fixture.userIds.length = 0;
      const [saved] = await db
        .select({ value: count() })
        .from(savedContentItems)
        .where(eq(savedContentItems.userId, userId));
      const [stories] = await db
        .select({ value: count() })
        .from(savedStories)
        .where(eq(savedStories.userId, userId));
      const [categories] = await db
        .select({ value: count() })
        .from(followedCategories)
        .where(eq(followedCategories.userId, userId));
      const [publishers] = await db
        .select({ value: count() })
        .from(followedPublishers)
        .where(eq(followedPublishers.userId, userId));
      expect([
        Number(saved.value),
        Number(stories.value),
        Number(categories.value),
        Number(publishers.value),
      ]).toEqual([0, 0, 0, 0]);

      const secondUser = await fixture.createUser();
      const secondItem = await fixture.createContentItem(endpointId);
      const secondStory = await fixture.createStory();
      await saveArticle({ userId: secondUser, contentItemId: secondItem });
      await saveStory({ userId: secondUser, storyClusterId: secondStory });

      await db.delete(contentItems).where(eq(contentItems.id, secondItem));
      await db.delete(storyClusters).where(eq(storyClusters.id, secondStory));
      const [itemSaves] = await db
        .select({ value: count() })
        .from(savedContentItems)
        .where(eq(savedContentItems.contentItemId, secondItem));
      const [storySaves] = await db
        .select({ value: count() })
        .from(savedStories)
        .where(eq(savedStories.storyClusterId, secondStory));
      expect([Number(itemSaves.value), Number(storySaves.value)]).toEqual([
        0, 0,
      ]);
    });
  });

  it("counts matching articles for followed categories and publishers", async () => {
    await withFixture(async (fixture) => {
      const userId = await fixture.createUser();
      const example = await fixture.createPublisher("Example News");
      const other = await fixture.createPublisher("Other News");
      const politicsLabel = `Politics ${randomUUID()}`;
      const sportsLabel = `Sports ${randomUUID()}`;

      await fixture.createContentItem(example.endpointId, {
        category: politicsLabel,
      });
      await fixture.createContentItem(example.endpointId, {
        category: politicsLabel.toLowerCase(),
      });
      await fixture.createContentItem(other.endpointId, {
        category: sportsLabel,
      });
      const wireItem = await fixture.createContentItem(other.endpointId, {
        category: null,
      });
      await fixture.addProvenance(wireItem, example.publisherName);

      await followCategory({ userId, category: politicsLabel });
      await followCategory({ userId, category: sportsLabel });
      await followPublisher({
        userId,
        publisherName: example.publisherName,
      });

      const categories = await listFollowedCategories({ userId });
      const byCategory = new Map(
        categories.items.map((item) => [item.category, item]),
      );
      expect(byCategory.get(politicsLabel)?.matchingArticleCount).toBe(2);
      expect(byCategory.get(sportsLabel)?.matchingArticleCount).toBe(1);
      expect(
        (await listFollowedPublishers({ userId })).items[0]
          ?.matchingArticleCount,
      ).toBe(3);
    });
  });

  it("summarizes counts and the latest saved items", async () => {
    await withFixture(async (fixture) => {
      const userId = await fixture.createUser();
      const { endpointId } = await fixture.createPublisher("Example News");
      const firstItem = await fixture.createContentItem(endpointId);
      const secondItem = await fixture.createContentItem(endpointId);
      const storyId = await fixture.createStory();

      await saveArticle({ userId, contentItemId: firstItem });
      await new Promise((resolve) => setTimeout(resolve, 10));
      await saveArticle({ userId, contentItemId: secondItem });
      await saveStory({ userId, storyClusterId: storyId });
      await followCategory({ userId, category: "Metro" });
      await followPublisher({ userId, publisherName: "Example News" });

      const summary = await getLibrarySummary(userId, { latestLimit: 1 });
      expect(summary).toMatchObject({
        savedArticles: 2,
        savedStories: 1,
        followedCategories: 1,
        followedPublishers: 1,
      });
      expect(summary.latestSavedArticles).toHaveLength(1);
      expect(summary.latestSavedStories).toHaveLength(1);
      expect(summary.latestSavedArticles[0]?.contentItemId).toBe(secondItem);
      expect(summary.latestSavedStories[0]?.storyClusterId).toBe(storyId);
      await expect(
        getLibrarySummary(userId, { latestLimit: 0 }),
      ).rejects.toMatchObject({ code: "invalid_input" });
      await expect(getLibrarySummary("not-a-uuid")).rejects.toBeInstanceOf(
        LibraryError,
      );
    });
  });
});
