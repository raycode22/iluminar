"use client";

import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import Link from "next/link";
import { formatDate } from "./account-api";
import { AccountSection } from "./account-section";
import {
  addFollow,
  describeLibraryFailure,
  fetchLibrary,
  mutateLibrary,
  removeEntry,
  type FollowEntry,
  type LibraryEntry,
  type LibraryPayload,
  type LibraryReadResult,
} from "./library-api";

type View =
  | { status: "loading" }
  | { status: "ready"; data: LibraryPayload }
  | { status: "error"; message: string; signIn: boolean };

type Notice = {
  tone: "success" | "error";
  message: string;
  signIn?: boolean;
};

function entryKey(entry: LibraryEntry): string {
  switch (entry.kind) {
    case "articles":
      return `article:${entry.contentItemId}`;
    case "stories":
      return `story:${entry.storyClusterId}`;
    case "categories":
      return `category:${entry.category}`;
    case "publishers":
      return `publisher:${entry.publisherName}`;
  }
}

function plural(count: number, word: string): string {
  return `${count} ${word}${count === 1 ? "" : "s"}`;
}

function savedLabel(value: string): string {
  const formatted = formatDate(value);
  return formatted ? `saved ${formatted}` : "saved date unavailable";
}

function viewFromRead(result: LibraryReadResult): View {
  if (result.ok) return { status: "ready", data: result.data };
  const failure = describeLibraryFailure(result.status, result.failure, "read");
  return {
    status: "error",
    message: failure.message,
    signIn: failure.signIn,
  };
}

function LibraryNotice({ notice }: { notice: Notice }) {
  return (
    <p
      role={notice.tone === "error" ? "alert" : "status"}
      className={`registry-message m-0${notice.tone === "error" ? " registry-error" : " registry-message-success"}`}
    >
      {notice.message}{" "}
      {notice.signIn ? (
        <Link className="link" href="/login?next=%2Faccount">
          Sign in
        </Link>
      ) : null}
    </p>
  );
}

function Summary({ data }: { data: LibraryPayload }) {
  const items = [
    { label: "Saved articles", value: data.summary.articleCount },
    { label: "Saved stories", value: data.summary.storyCount },
    { label: "Followed categories", value: data.summary.categoryCount },
    { label: "Followed publishers", value: data.summary.publisherCount },
  ];
  return (
    <div className="grid gap-1">
      <dl className="library-summary">
        {items.map((item) => (
          <div key={item.label}>
            <dt>{item.label}</dt>
            <dd>{item.value}</dd>
          </div>
        ))}
      </dl>
      <p className="method-note m-0">
        Counts describe only the stored sample returned by the reading library,
        not all of Iluminar&apos;s collected coverage.
      </p>
    </div>
  );
}

export function AccountLibrary() {
  const [view, setView] = useState<View>({ status: "loading" });
  const [notice, setNotice] = useState<Notice | null>(null);
  const [pending, setPending] = useState<string | null>(null);
  const [categoryDraft, setCategoryDraft] = useState("");
  const [publisherDraft, setPublisherDraft] = useState("");

  useEffect(() => {
    const controller = new AbortController();
    fetchLibrary(controller.signal)
      .then((result) => {
        if (!controller.signal.aborted) setView(viewFromRead(result));
      })
      .catch(() => {
        // An aborted read leaves the previous view in place.
      });
    return () => controller.abort();
  }, []);

  async function reload() {
    setView({ status: "loading" });
    const result = await fetchLibrary().catch(() => null);
    if (result) setView(viewFromRead(result));
  }

  async function remove(entry: LibraryEntry) {
    if (view.status !== "ready" || pending !== null) return;
    const previous = view.data;
    setPending(entryKey(entry));
    setNotice(null);
    setView({ status: "ready", data: removeEntry(previous, entry) });
    const result = await mutateLibrary(entry, "DELETE");
    if (result.ok) {
      setNotice({ tone: "success", message: "Removed from your library." });
    } else {
      setView({ status: "ready", data: previous });
      const failure = describeLibraryFailure(
        result.status,
        result.failure,
        "remove",
      );
      setNotice({
        tone: "error",
        message: failure.message,
        signIn: failure.signIn,
      });
    }
    setPending(null);
  }

  async function follow(entry: FollowEntry) {
    if (view.status !== "ready" || pending !== null) return;
    const previous = view.data;
    setPending(entryKey(entry));
    setNotice(null);
    setView({
      status: "ready",
      data: addFollow(previous, entry, new Date().toISOString()),
    });
    const result = await mutateLibrary(entry, "POST");
    if (result.ok) {
      setNotice({
        tone: "success",
        message:
          entry.kind === "categories"
            ? `Following ${entry.category}.`
            : `Following ${entry.publisherName}.`,
      });
      const refreshed = await fetchLibrary();
      if (refreshed.ok) {
        setView({ status: "ready", data: refreshed.data });
      }
    } else {
      setView({ status: "ready", data: previous });
      const failure = describeLibraryFailure(
        result.status,
        result.failure,
        "follow",
      );
      setNotice({
        tone: "error",
        message: failure.message,
        signIn: failure.signIn,
      });
    }
    setPending(null);
  }

  function onFollowCategory(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const category = categoryDraft.trim();
    if (!category) return;
    setCategoryDraft("");
    void follow({ kind: "categories", category });
  }

  function onFollowPublisher(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const publisherName = publisherDraft.trim();
    if (!publisherName) return;
    setPublisherDraft("");
    void follow({ kind: "publishers", publisherName });
  }

  return (
    <AccountSection
      id="account-library-heading"
      title="Reading library"
      description="Saved articles and stories, plus followed categories and publishers. Each control writes to the stored library and reflects the server response."
    >
      {notice ? <LibraryNotice notice={notice} /> : null}

      {view.status === "loading" ? (
        <p className="method-note m-0" role="status" aria-busy="true">
          Reading your stored library…
        </p>
      ) : view.status === "error" ? (
        <div className="grid justify-items-start gap-2">
          <p role="alert" className="registry-message registry-error m-0">
            {view.message}{" "}
            {view.signIn ? (
              <Link className="link" href="/login?next=%2Faccount">
                Sign in
              </Link>
            ) : null}
          </p>
          <button
            type="button"
            className="btn-reader-ghost"
            onClick={() => void reload()}
          >
            Try again
          </button>
        </div>
      ) : (
        <div className="grid gap-4">
          <Summary data={view.data} />

          <section
            className="library-section"
            aria-labelledby="library-articles-heading"
          >
            <div className="library-section-heading">
              <h3 id="library-articles-heading">Saved articles</h3>
              <span className="badge badge-ghost badge-sm">
                {plural(view.data.articles.length, "stored item")}
              </span>
            </div>
            {view.data.articles.length === 0 ? (
              <p className="method-note m-0">
                Nothing saved yet. Use Save on an article to keep it here.
              </p>
            ) : (
              <ul className="library-list">
                {view.data.articles.map((article) => (
                  <li key={article.contentItemId}>
                    <div className="library-entry-main">
                      <Link
                        className="quiet-link"
                        href={`/articles/${article.contentItemId}`}
                      >
                        {article.title}
                      </Link>
                      <p className="library-entry-meta">
                        {article.publisherName}
                        {article.publishedAt
                          ? ` · published ${formatDate(article.publishedAt) ?? "date unavailable"}`
                          : ""}
                        {` · ${savedLabel(article.savedAt)}`}
                      </p>
                      {article.storyId ? (
                        <Link
                          className="quiet-link text-xs"
                          href={`/stories/${article.storyId}`}
                        >
                          Coverage file
                        </Link>
                      ) : null}
                    </div>
                    <button
                      type="button"
                      className="library-remove"
                      aria-label={`Remove saved article: ${article.title}`}
                      disabled={pending !== null}
                      onClick={() =>
                        void remove({
                          kind: "articles",
                          contentItemId: article.contentItemId,
                        })
                      }
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            className="library-section"
            aria-labelledby="library-stories-heading"
          >
            <div className="library-section-heading">
              <h3 id="library-stories-heading">Saved stories</h3>
              <span className="badge badge-ghost badge-sm">
                {plural(view.data.stories.length, "stored item")}
              </span>
            </div>
            {view.data.stories.length === 0 ? (
              <p className="method-note m-0">
                No coverage files saved. Use Save on a story page.
              </p>
            ) : (
              <ul className="library-list">
                {view.data.stories.map((story) => (
                  <li key={story.storyClusterId}>
                    <div className="library-entry-main">
                      <Link
                        className="quiet-link"
                        href={`/stories/${story.storyClusterId}`}
                      >
                        {story.title}
                      </Link>
                      <p className="library-entry-meta">
                        {plural(story.publisherCount, "publisher")}
                        {` · ${savedLabel(story.savedAt)}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="library-remove"
                      aria-label={`Remove saved story: ${story.title}`}
                      disabled={pending !== null}
                      onClick={() =>
                        void remove({
                          kind: "stories",
                          storyClusterId: story.storyClusterId,
                        })
                      }
                    >
                      Remove
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </section>

          <section
            className="library-section"
            aria-labelledby="library-categories-heading"
          >
            <div className="library-section-heading">
              <h3 id="library-categories-heading">Followed categories</h3>
              <span className="badge badge-ghost badge-sm">
                {plural(view.data.categories.length, "stored item")}
              </span>
            </div>
            {view.data.categories.length === 0 ? (
              <p className="method-note m-0">
                No categories followed yet. Follow one below.
              </p>
            ) : (
              <ul className="library-list">
                {view.data.categories.map((item) => (
                  <li key={item.category}>
                    <div className="library-entry-main">
                      <strong>{item.category}</strong>
                      <p className="library-entry-meta">
                        {plural(item.matchingArticles, "matching article")} in
                        the stored sample
                        {` · followed ${formatDate(item.followedAt) ?? "date unavailable"}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="library-remove"
                      aria-label={`Unfollow category: ${item.category}`}
                      disabled={pending !== null}
                      onClick={() =>
                        void remove({
                          kind: "categories",
                          category: item.category,
                        })
                      }
                    >
                      Unfollow
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="library-follow"
              onSubmit={onFollowCategory}
              aria-label="Follow a category"
            >
              <label className="grid gap-1 text-sm">
                Follow a category
                <input
                  className="input input-bordered input-sm"
                  name="category"
                  type="text"
                  required
                  maxLength={120}
                  placeholder="e.g. Politics"
                  value={categoryDraft}
                  onChange={(event) => setCategoryDraft(event.target.value)}
                />
              </label>
              <button
                className="btn-reader-ghost"
                type="submit"
                disabled={pending !== null || categoryDraft.trim() === ""}
              >
                Follow
              </button>
            </form>
          </section>

          <section
            className="library-section"
            aria-labelledby="library-publishers-heading"
          >
            <div className="library-section-heading">
              <h3 id="library-publishers-heading">Followed publishers</h3>
              <span className="badge badge-ghost badge-sm">
                {plural(view.data.publishers.length, "stored item")}
              </span>
            </div>
            {view.data.publishers.length === 0 ? (
              <p className="method-note m-0">
                No publishers followed yet. Follow one below.
              </p>
            ) : (
              <ul className="library-list">
                {view.data.publishers.map((item) => (
                  <li key={item.publisherName}>
                    <div className="library-entry-main">
                      <strong>{item.publisherName}</strong>
                      <p className="library-entry-meta">
                        {plural(item.matchingArticles, "matching article")} in
                        the stored sample
                        {` · followed ${formatDate(item.followedAt) ?? "date unavailable"}`}
                      </p>
                    </div>
                    <button
                      type="button"
                      className="library-remove"
                      aria-label={`Unfollow publisher: ${item.publisherName}`}
                      disabled={pending !== null}
                      onClick={() =>
                        void remove({
                          kind: "publishers",
                          publisherName: item.publisherName,
                        })
                      }
                    >
                      Unfollow
                    </button>
                  </li>
                ))}
              </ul>
            )}
            <form
              className="library-follow"
              onSubmit={onFollowPublisher}
              aria-label="Follow a publisher"
            >
              <label className="grid gap-1 text-sm">
                Follow a publisher
                <input
                  className="input input-bordered input-sm"
                  name="publisher"
                  type="text"
                  required
                  maxLength={200}
                  placeholder="Exact publisher name"
                  value={publisherDraft}
                  onChange={(event) => setPublisherDraft(event.target.value)}
                />
              </label>
              <button
                className="btn-reader-ghost"
                type="submit"
                disabled={pending !== null || publisherDraft.trim() === ""}
              >
                Follow
              </button>
            </form>
          </section>
        </div>
      )}
    </AccountSection>
  );
}
