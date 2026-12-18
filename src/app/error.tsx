"use client";

export default function ErrorPage({
  error,
  reset,
}: {
  error: Error & { digest?: string };
  reset: () => void;
}) {
  return (
    <section className="notice" role="alert">
      <strong>Unable to display this view</strong>
      <span>
        The application encountered an unexpected error.
        {error.digest ? ` Reference: ${error.digest}` : ""}
      </span>
      <button type="button" className="nav-link" onClick={reset}>
        Try again
      </button>
    </section>
  );
}
