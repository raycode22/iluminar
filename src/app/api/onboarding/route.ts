import { z } from "zod";
import { handleApiError, requirePermission } from "@/server/api";
import {
  authorizationFilterValues,
  getOnboardingOverview,
} from "@/modules/onboarding/summary";

const querySchema = z.object({
  filter: z.enum(authorizationFilterValues).optional(),
  search: z.string().trim().max(200).default(""),
});

export async function GET(request: Request) {
  const authorization = await requirePermission(request, "sources.manage");
  if (!authorization.ok) return authorization.response;
  try {
    const url = new URL(request.url);
    const query = querySchema.parse({
      filter: url.searchParams.get("filter") ?? undefined,
      search: url.searchParams.get("search") ?? "",
    });
    const overview = await getOnboardingOverview(query);
    return Response.json({
      ...overview,
      disclosure: {
        audience: "operator_only",
        note: "Registered, verified, authorized, active, and ingested are separate states. Prepared requests are not submitted requests, and submitted requests are not approvals.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
