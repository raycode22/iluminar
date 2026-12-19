import { z } from "zod";
import { apiError, handleApiError } from "@/server/api";
import { getRealStory } from "@/modules/articles/queries";

export async function GET(
  _request: Request,
  context: { params: Promise<{ storyId: string }> },
) {
  try {
    const { storyId } = z
      .object({ storyId: z.string().uuid() })
      .parse(await context.params);
    const result = await getRealStory(storyId);
    if (!result) return apiError(404, "NOT_FOUND", "Story was not found");
    return Response.json({
      data: {
        ...result.story,
        items: result.items,
        itemCount: result.items.length,
        publisherCount: new Set(result.items.map((item) => item.publisherName))
          .size,
      },
      disclosure: {
        dataKind: "real_ingested_records",
        note: "Story membership is an explainable candidate grouping, not a verified event identity. Uncertain matches require human review.",
      },
    });
  } catch (error) {
    return handleApiError(error);
  }
}
