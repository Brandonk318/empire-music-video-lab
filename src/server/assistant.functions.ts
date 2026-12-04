import { createServerFn } from "@tanstack/react-start";

export const askStudio = createServerFn({ method: "POST" })
  .validator((input: unknown) => {
    if (!input || typeof input !== "object") throw new Error("Ask a question first.");
    const raw = input as { prompt?: unknown; context?: unknown };
    const prompt = String(raw.prompt ?? "").trim().slice(0, 800);
    const context = String(raw.context ?? "").trim().slice(0, 1200);
    if (!prompt) throw new Error("Ask a question first.");
    return { prompt, context };
  })
  .handler(async ({ data }) => {
    const apiKey = process.env.XAI_API_KEY;
    if (!apiKey) {
      return { ok: false as const, error: "The studio assistant isn't available in this environment. The pattern tools still run on this device." };
    }
    const response = await fetch("https://api.x.ai/v1/chat/completions", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
        Authorization: `Bearer ${apiKey}`,
      },
      body: JSON.stringify({
        model: "grok-4.5",
        max_tokens: 320,
        temperature: 0.7,
        messages: [
          {
            role: "system",
            content:
              "You are the composer sitting in Engineer 9, a browser studio. Reply in under 140 words, plain sentences, no headings. Give one concrete musical move in the song's key: a rhythm, a voicing, or a lyric stress. Do not claim you edited the project.",
          },
          {
            role: "user",
            content: data.context ? `Song: ${data.context}\n\nQuestion: ${data.prompt}` : data.prompt,
          },
        ],
      }),
    });
    if (!response.ok) return { ok: false as const, error: `Assistant unavailable (${response.status}).` };
    const body = (await response.json()) as { choices?: { message?: { content?: string } }[] };
    const text = body.choices?.[0]?.message?.content?.trim() ?? "";
    if (!text) return { ok: false as const, error: "The assistant returned an empty note." };
    return { ok: true as const, text };
  });
