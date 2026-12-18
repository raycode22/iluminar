import { z } from "zod";
import { eq } from "drizzle-orm";
import { db } from "@/server/db";
import { users } from "@/server/db/schema";
import { hashPassword } from "@/modules/auth/password";
import {
  handleApiError,
  recordAuditEvent,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";

const provisionSchema = z.object({
  email: z
    .string()
    .trim()
    .email()
    .max(320)
    .transform((value) => value.toLowerCase()),
  displayName: z.string().trim().min(1).max(200),
  password: z.string().min(12).max(1024),
  role: z.enum(["administrator", "editor", "reviewer", "analyst", "read_only"]),
});

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "users.manage");
  if (!authorization.ok) return authorization.response;

  try {
    const body = provisionSchema.parse(await request.json());
    const credentials = await hashPassword(body.password);
    const [existing] = await db
      .select({ id: users.id })
      .from(users)
      .where(eq(users.email, body.email))
      .limit(1);
    if (existing) {
      return Response.json(
        {
          error: {
            code: "USER_EXISTS",
            message: "A user with this email already exists",
          },
        },
        { status: 409 },
      );
    }
    const [row] = await db
      .insert(users)
      .values({
        email: body.email,
        displayName: body.displayName,
        passwordHash: credentials.hash,
        passwordSalt: credentials.salt,
        role: body.role,
      })
      .returning({
        id: users.id,
        email: users.email,
        displayName: users.displayName,
        role: users.role,
        status: users.status,
      });
    await recordAuditEvent(
      request,
      authorization.user.id,
      "user.provision",
      "user",
      row.id,
      { role: body.role },
    );
    return Response.json({ data: row }, { status: 201 });
  } catch (error) {
    return handleApiError(error);
  }
}
