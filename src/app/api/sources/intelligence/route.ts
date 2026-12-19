import { handleApiError, requirePermission } from "@/server/api";
import { getSourceIntelligence } from "@/modules/sources/intelligence";

export async function GET(request: Request) {
  const authorization = await requirePermission(request, "content.read");
  if (!authorization.ok) return authorization.response;
  try {
    const result = await getSourceIntelligence();
    return Response.json({
      ...result,
      disclosure: {
        note: "Metadata completeness is not editorial credibility. Publisher independence is counted only from verified relationships; unknown ownership is reported separately. These sources are not representative of all Philippine media.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
