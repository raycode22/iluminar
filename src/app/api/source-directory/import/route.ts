import { readFile } from "node:fs/promises";
import path from "node:path";
import {
  handleApiError,
  requirePermission,
  validateMutationOrigin,
} from "@/server/api";
import { hashRequestContext } from "@/modules/auth/session";
import {
  importSourceDirectory,
  sourceDirectoryFilename,
} from "@/modules/source-directory/importer";

export async function POST(request: Request) {
  const csrf = validateMutationOrigin(request);
  if (csrf) return csrf;
  const authorization = await requirePermission(request, "sources.manage");
  if (!authorization.ok) return authorization.response;

  try {
    const sourcePath = path.join(
      process.cwd(),
      "data",
      "source-directory",
      sourceDirectoryFilename,
    );
    const csv = await readFile(sourcePath, "utf8");
    const result = await importSourceDirectory(csv, {
      userId: authorization.user.id,
      ipHash:
        hashRequestContext(request.headers.get("x-forwarded-for")) ?? null,
    });
    return Response.json({ data: result });
  } catch (error) {
    return handleApiError(error);
  }
}
