import { notFound } from "next/navigation";
import { findAdminSection } from "../admin-sections";
import { AdminSectionPlaceholder } from "../section-placeholder";

export const dynamic = "force-dynamic";

export default async function AdminSectionPage({
  params,
}: {
  params: Promise<{ section: string[] }>;
}) {
  const { section } = await params;
  const found = findAdminSection(section);
  if (!found || found.slug === "") notFound();
  return <AdminSectionPlaceholder section={found} />;
}
