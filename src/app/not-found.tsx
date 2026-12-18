import Link from "next/link";

export default function NotFound() {
  return (
    <section className="notice alert alert-info" role="status">
      <strong>Page not found</strong>
      <span>The requested Iluminar view does not exist.</span>
      <Link className="btn btn-primary" href="/">
        Return to dashboard
      </Link>
    </section>
  );
}
