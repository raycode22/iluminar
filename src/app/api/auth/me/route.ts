import { getSession } from "@/modules/auth/session";
import { apiError } from "@/server/api";

export async function GET(request: Request) {
  const user = await getSession(request);
  if (!user) {
    return apiError(401, "UNAUTHENTICATED", "Authentication is required");
  }
  return Response.json({ data: user });
}
