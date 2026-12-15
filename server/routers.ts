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
  price: z.number().min(0).nullable(),
  notes: z.string().max(500),
  confidence: z.number().min(0).max(1),
});

const saleIdentificationSchema = z.object({
  matches: z.array(z.object({
    id: z.string(),
    confidence: z.number().min(0).max(1),
  })).max(10),
  guess: z.object({
    name: z.string().nullable(),
    price: z.number().min(0).nullable(),
    quantity: z.number().int().min(1).max(100).nullable(),
  }),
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
          ? "Inspect the clothing item in this photo. Identify the item and estimate quantity only if multiple matching items are clearly visible and can be counted reliably."
          : "Inspect this clothing item and describe only attributes clearly visible in the photo.";
        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content: "You are a careful clothing inventory assistant. Return only the requested JSON object. Suggest a concise inventory name and broad apparel category. Use 'Unknown' for colour or size when not clearly visible; never guess size, brand, fabric, or price. Transcribe a price only when a price tag is clearly readable; otherwise return null. For quantity, use 1 when a reliable count is not possible. Keep notes factual and brief.",
            },
            {
              role: "user",
              content: [
                { type: "text", text: `${prompt} Return fields: name, category, colour, size, quantity, price, notes, confidence (0 to 1). Use null for price when it cannot be read.` },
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
                  price: { type: ["number", "null"] },
                  notes: { type: "string" },
                  confidence: { type: "number" },
                },
                required: ["name", "category", "colour", "size", "quantity", "price", "notes", "confidence"],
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
    identifySaleItem: protectedProcedure
      .input(z.object({
        imageDataUrl: z.string()
          .max(7_000_000)
          .regex(/^data:image\/(?:jpeg|png|webp);base64,/i, "Capture a JPEG, PNG, or WebP photo."),
        items: z.array(z.object({
          id: z.string().min(1).max(100),
          name: z.string().min(1).max(120),
          category: z.string().max(80).optional(),
          size: z.string().max(60).optional(),
          colour: z.string().max(60).optional(),
          image: z.string().max(200_000)
            .refine((value) => /^https:\/\//i.test(value) || /^data:image\/(?:jpeg|png|webp);base64,/i.test(value), "Inventory photos must be secure image URLs.")
            .optional(),
        })).max(100),
      }))
      .mutation(async ({ input }) => {
        const referenceImages = input.items.flatMap((item) => item.image ? [
          { type: "text" as const, text: `Reference inventory item ${item.id}: ${item.name}` },
          { type: "image_url" as const, image_url: { url: item.image, detail: "low" as const } },
        ] : []);
        const candidates = input.items.map(({ id, name, category, size, colour }) => ({ id, name, category, size, colour }));
        const response = await invokeLLM({
          messages: [
            {
              role: "system",
              content: "You identify clothing inventory items by comparing a live item photo with the supplied store inventory names, attributes, and reference photos. Never select an item outside the supplied candidate list. Return up to three candidates in descending visual/name similarity with confidence from 0 to 1. Return no candidates if none is a reasonable match. For a new-item guess, provide a short visible item name; provide a price only when a price is clearly readable in the photo, and quantity only when a count is clearly visible. Use null rather than inventing details.",
            },
            {
              role: "user",
              content: [
                { type: "text", text: `Compare the live photo to these inventory candidates from this staff member's store: ${JSON.stringify(candidates)}. Return the best three possible matches and a new-item guess.` },
                { type: "image_url", image_url: { url: input.imageDataUrl, detail: "high" } },
                ...referenceImages,
              ],
            },
          ],
          responseFormat: {
            type: "json_schema",
            json_schema: {
              name: "smart_sale_identification",
              strict: true,
              schema: {
                type: "object",
                properties: {
                  matches: {
                    type: "array",
                    items: {
                      type: "object",
                      properties: {
                        id: { type: "string" },
                        confidence: { type: "number" },
                      },
                      required: ["id", "confidence"],
                      additionalProperties: false,
                    },
                  },
                  guess: {
                    type: "object",
                    properties: {
                      name: { type: ["string", "null"] },
                      price: { type: ["number", "null"] },
                      quantity: { type: ["integer", "null"] },
                    },
                    required: ["name", "price", "quantity"],
                    additionalProperties: false,
                  },
                },
                required: ["matches", "guess"],
                additionalProperties: false,
              },
            },
          },
        });
        const content = response.choices[0]?.message.content;
        const text = typeof content === "string"
          ? content
          : content?.map((part) => part.type === "text" ? part.text : "").join("");
        if (!text) throw new Error("The AI service returned no item identification.");
        const result = saleIdentificationSchema.parse(JSON.parse(text));
        const validIds = new Set(input.items.map((item) => item.id));
        return {
          ...result,
          matches: result.matches
            .filter((match) => validIds.has(match.id))
            .sort((first, second) => second.confidence - first.confidence)
            .filter((match, index, matches) => matches.findIndex((candidate) => candidate.id === match.id) === index)
            .slice(0, 3),
        };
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
