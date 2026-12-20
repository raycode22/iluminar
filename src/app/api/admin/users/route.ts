import { z } from "zod";
import {
  and,
  count,
  desc,
  eq,
  gt,
  ilike,
  inArray,
  isNull,
  or,
} from "drizzle-orm";
import { db } from "@/server/db";
import { sessions, users } from "@/server/db/schema";
import { hashPassword } from "@/modules/auth/password";
import {
  userRoleSchema,
  userSummaryProjection,
} from "@/modules/auth/user-administration";
import {
  handleApiError,
  recordAuditEvent,
  requireAdministratorApi,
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

const listQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  pageSize: z.coerce.number().int().min(1).max(100).default(25),
  search: z.string().trim().max(200).default(""),
  role: userRoleSchema.optional(),
  status: z.string().trim().max(40).optional(),
});

export async function GET(request: Request) {
  const authorization = await requireAdministratorApi(request);
  if (!authorization.ok) return authorization.response;

  try {
    const url = new URL(request.url);
    const query = listQuerySchema.parse({
      page: url.searchParams.get("page") ?? 1,
      pageSize: url.searchParams.get("pageSize") ?? 25,
      search: url.searchParams.get("search") ?? "",
      role: url.searchParams.get("role") ?? undefined,
      status: url.searchParams.get("status") ?? undefined,
    });
    const filters = [];
    if (query.search) {
      const pattern = `%${query.search}%`;
      filters.push(
        or(ilike(users.email, pattern), ilike(users.displayName, pattern)),
      );
    }
    if (query.role) filters.push(eq(users.role, query.role));
    if (query.status) filters.push(eq(users.status, query.status));
    const where = filters.length ? and(...filters) : undefined;
    const offset = (query.page - 1) * query.pageSize;

    const [rows, [{ value: total }]] = await Promise.all([
      db
        .select(userSummaryProjection)
        .from(users)
        .where(where)
        .orderBy(desc(users.createdAt), desc(users.id))
        .limit(query.pageSize)
        .offset(offset),
      db.select({ value: count() }).from(users).where(where),
    ]);

    const ids = rows.map((row) => row.id);
    const activeSessions = ids.length
      ? await db
          .select({ userId: sessions.userId, value: count() })
          .from(sessions)
          .where(
            and(
              inArray(sessions.userId, ids),
              isNull(sessions.revokedAt),
              gt(sessions.expiresAt, new Date()),
            ),
          )
          .groupBy(sessions.userId)
      : [];
    const activeByUser = new Map(
      activeSessions.map((row) => [row.userId, Number(row.value)]),
    );

    return Response.json({
      data: rows.map((row) => ({
        ...row,
        activeSessionCount: activeByUser.get(row.id) ?? 0,
      })),
      pagination: {
        page: query.page,
        pageSize: query.pageSize,
        total: Number(total),
        totalPages: Math.ceil(Number(total) / query.pageSize),
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}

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
