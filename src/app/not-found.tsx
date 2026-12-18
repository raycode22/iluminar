import Link from "next/link";

export default function NotFound() {
  return (
    <section className="notice" role="status">
      <strong>Page not found</strong>
      <span>The requested Iluminar view does not exist.</span>
      <Link className="nav-link" href="/">
        Return to dashboard
      </Link>
    </section>
  );
}
