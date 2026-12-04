import { COOKIE_NAME } from "@shared/const";
import { z } from "zod";
import { getSessionCookieOptions } from "./_core/cookies";
import { invokeLLM } from "./_core/llm";
import { systemRouter } from "./_core/systemRouter";
import { protectedProcedure, publicProcedure, router } from "./_core/trpc";

const clothingSuggestionSchema = z.object({
  name: z.string().trim().min(1).max(100),
  category: z.string().trim().min(1).max(60),
  colour: z.string().trim().min(1).max(60),
  size: z.string().trim().min(1).max(40),
  quantity: z.number().int().min(1).max(100),
  notes: z.string().max(500),
  confidence: z.number().min(0).max(1),
});

export const appRouter = router({
    // if you need to use socket.io, read and register route in server/_core/index.ts, all api should start with '/api/' so that the gateway can route correctly
  system: systemRouter,
  auth: router({
    me: publicProcedure.query(opts => opts.ctx.user),
    logout: publicProcedure.mutation(({ ctx }) => {
      const cookieOptions = getSessionCookieOptions(ctx.req);
      ctx.res.clearCookie(COOKIE_NAME, { ...cookieOptions, maxAge: -1 });
      return {
        success: true,
      } as const;
    }),
  }),

  inventory: router({
    analyzeClothing: protectedProcedure
      .input(z.object({
        imageDataUrl: z.string()
          .max(7_000_000)
          .regex(/^data:image\/(?:jpeg|png|webp);base64,/i, "Upload a JPEG, PNG, or WebP image."),
        mode: z.enum(["shelf", "individual"]),
      }))
      .mutation(async ({ input }) => {
        const prompt = input.mode === "shelf"
          ? "Inspect this clothing shelf or rack. Identify the most prominent clearly visible clothing item and estimate its count only if it can be counted reliably."
          : "Inspect this clothing item and describe only attributes clearly visible in the photo.";
        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content: "You are a careful clothing inventory assistant. Return only the requested JSON object. Suggest a concise inventory name and broad apparel category. Use 'Unknown' for colour or size when not clearly visible; never guess size, brand, fabric, price, or exact count. For quantity, use 1 when a reliable count is not possible. Keep notes factual and brief.",
            },
            {
              role: "user",
              content: [
                { type: "text", text: `${prompt} Return fields: name, category, colour, size, quantity, notes, confidence (0 to 1).` },
                { type: "image_url", image_url: { url: input.imageDataUrl, detail: "high" } },
              ],
            },
          ],
          responseFormat: {
            type: "json_schema",
            json_schema: {
              name: "clothing_inventory_suggestion",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  name: { type: "string" },
                  category: { type: "string" },
                  colour: { type: "string" },
                  size: { type: "string" },
                  quantity: { type: "integer" },
                  notes: { type: "string" },
                  confidence: { type: "number" },
                },
                required: ["name", "category", "colour", "size", "quantity", "notes", "confidence"],
                additionalProperties: false,
              },
            },
          },
        });
        const content = response.choices[0]?.message.content;
        const text = typeof content === "string"
          ? content
          : content?.map((part) => part.type === "text" ? part.text : "").join("");
        if (!text) throw new Error("The AI service returned no clothing analysis.");
        return clothingSuggestionSchema.parse(JSON.parse(text));
      }),
  }),

  // TODO: add feature routers here, e.g.
  // todo: router({
  //   list: protectedProcedure.query(({ ctx }) =>
  //     db.getUserTodos(ctx.user.id)
  //   ),
  // }),
});

export type AppRouter = typeof appRouter;
