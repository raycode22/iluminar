import { z } from "zod";

const publicHttpUrlSchema = z
  .string()
  .url()
  .refine((value) => {
    const url = new URL(value);
    return url.protocol === "http:" || url.protocol === "https:";
  });

export function canonicalizeArticleUrl(value: string): string {
  publicHttpUrlSchema.parse(value);
  const url = new URL(value);
  url.hash = "";
  for (const key of [
    "utm_source",
    "utm_medium",
    "utm_campaign",
    "utm_term",
    "utm_content",
    "fbclid",
    "gclid",
  ]) {
    url.searchParams.delete(key);
  }
  url.hostname = url.hostname.toLowerCase();
  url.username = "";
  url.password = "";
  if (
    (url.protocol === "https:" && url.port === "443") ||
    (url.protocol === "http:" && url.port === "80")
  ) {
    url.port = "";
  }
  if (url.pathname !== "/" && url.pathname.endsWith("/")) {
    url.pathname = url.pathname.replace(/\/+$/, "");
  }
  url.searchParams.sort();
  return url.toString();
}
