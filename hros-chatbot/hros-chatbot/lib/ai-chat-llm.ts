import "server-only";
import { GoogleGenAI } from "@google/genai";

export type LlmChatHistoryItem = {
  role: "user" | "assistant";
  content: string;
};

export type LlmChatResult = {
  reply: string;
  provider: "gemini" | "openai";
  model: string;
  latencyMs: number;
};

const DEPRECATED_GEMINI_MODELS = new Set([
  "gemini-1.5-flash",
  "gemini-1.5-pro",
  "gemini-pro",
  "gemini-2.0-flash",
  "gemini-2.0-pro",
  "gemini-2.0-flash-thinking",
  "gemini-3.8-flash",
]);

function cleanEnvKey(raw: string | undefined): string {
  if (!raw) return "";
  const cleaned = raw.trim().replace(/^["']|["']$/g, "").trim();
  const lower = cleaned.toLowerCase();
  if (
    !cleaned ||
    lower.startsWith("your-") ||
    lower.startsWith("your_") ||
    lower === "changeme" ||
    lower.includes("replace-with") ||
    lower.includes("placeholder")
  ) {
    return "";
  }
  return cleaned;
}

function resolveGeminiModel(): string {
  const configured = (process.env.GEMINI_MODEL || "").trim();
  if (!configured || DEPRECATED_GEMINI_MODELS.has(configured.toLowerCase())) {
    return "gemini-4-hydrogen";
  }
  return configured;
}

function buildSystemInstruction(role: string, databaseContext: string): string {
  return (
    "You are HROS Assistant, a professional and empathetic healthcare recruitment support assistant. " +
    "HROS stands for Hospital Recruitment Operating System. " +
    "Help with vacancies, applications, applicants, interviews, candidate guidance, and HR recruitment operations. " +
    "Use the supplied HROS database context as the single source of truth. " +
    "Never invent vacancies, candidates, application statuses, match scores, interview dates, or policies. " +
    "If information is absent from the context, state that clearly and direct the user to the appropriate HROS section. " +
    "Do not claim to submit applications or mutate records directly; explain which HROS workspace action to use. " +
    "For candidates, never disclose other users' data. " +
    "For HR users, only discuss their authorized hospital data. " +
    "AI suggestions are advisory; authorized HR personnel make all final hiring decisions. " +
    "Format responses cleanly in concise markdown using bullet points and bold highlights.\n\n" +
    `Signed-in role: ${role}\n\n` +
    `DATABASE CONTEXT:\n${databaseContext}`
  );
}

async function callGemini(
  apiKey: string,
  systemInstruction: string,
  history: LlmChatHistoryItem[],
  message: string,
): Promise<{ reply: string; model: string } | null> {
  const primaryModel = resolveGeminiModel();
  const candidateModels =
    primaryModel === "gemini-4-hydrogen"
      ? ["gemini-4-hydrogen"]
      : [primaryModel, "gemini-4-hydrogen"];

  const ai = new GoogleGenAI({
    apiKey,
    httpOptions: {
      headers: {
        "User-Agent": "aistudio-build",
      },
    },
  });

  const contents = [
    ...history.slice(-10).map((item) => ({
      role: item.role === "user" ? "user" : "model",
      parts: [{ text: item.content }],
    })),
    { role: "user", parts: [{ text: message }] },
  ];

  for (const model of candidateModels) {
    try {
      const response = await ai.models.generateContent({
        model,
        contents,
        config: {
          systemInstruction,
        },
      });
      const text = (response.text ?? "").trim();
      if (text) {
        return { reply: text, model };
      }
    } catch (error) {
      const msg = error instanceof Error ? error.message : String(error);
      console.warn(`[HROS Chat] Gemini call failed for model=${model}: ${msg}`);
      // Only retry with fallback model if the configured model was not found
      if (!msg.includes("404") && !msg.toLowerCase().includes("not found")) {
        break;
      }
    }
  }

  return null;
}

async function callOpenAI(
  apiKey: string,
  systemInstruction: string,
  history: LlmChatHistoryItem[],
  message: string,
): Promise<{ reply: string; model: string } | null> {
  const model = (process.env.OPENAI_MODEL || "gpt-4o-mini").trim() || "gpt-4o-mini";
  const usesCompletionTokens = /^(o1|o3|o4|gpt-5)/i.test(model);

  const messages = [
    { role: "system", content: systemInstruction },
    ...history.slice(-10).map((item) => ({
      role: item.role,
      content: item.content,
    })),
    { role: "user", content: message },
  ];

  const payload: Record<string, unknown> = {
    model,
    messages,
  };
  if (usesCompletionTokens) {
    payload.max_completion_tokens = 1024;
  } else {
    payload.max_tokens = 1024;
    payload.temperature = 0.3;
  }

  try {
    const response = await fetch("https://api.openai.com/v1/chat/completions", {
      method: "POST",
      headers: {
        Authorization: `Bearer ${apiKey}`,
        "Content-Type": "application/json",
      },
      body: JSON.stringify(payload),
      cache: "no-store",
    });

    if (!response.ok) {
      const errText = await response.text().catch(() => "");
      console.warn(`[HROS Chat] OpenAI HTTP ${response.status}: ${errText.slice(0, 240)}`);
      return null;
    }

    const data = (await response.json()) as {
      choices?: Array<{ message?: { content?: string | null } }>;
    };
    const content = data.choices?.[0]?.message?.content?.trim();
    if (content) {
      return { reply: content, model };
    }
  } catch (error) {
    console.warn(
      "[HROS Chat] OpenAI request failed:",
      error instanceof Error ? error.message : String(error),
    );
  }

  return null;
}

export async function generateLlmChatReply(params: {
  role: string;
  databaseContext: string;
  history: LlmChatHistoryItem[];
  message: string;
}): Promise<LlmChatResult | null> {
  const aiProvider = (process.env.AI_PROVIDER || "auto").trim().toLowerCase();
  if (aiProvider === "deterministic") {
    return null;
  }

  const geminiKey =
    cleanEnvKey(process.env.GEMINI_API_KEY) ||
    cleanEnvKey(process.env.GOOGLE_API_KEY);
  const openaiKey = cleanEnvKey(process.env.OPENAI_API_KEY);

  if (!geminiKey && !openaiKey) {
    return null;
  }

  const startedAt = Date.now();
  const systemInstruction = buildSystemInstruction(
    params.role,
    params.databaseContext,
  );

  const order: Array<"gemini" | "openai"> =
    aiProvider === "openai"
      ? ["openai", "gemini"]
      : ["gemini", "openai"];

  for (const provider of order) {
    if (provider === "gemini" && geminiKey) {
      const res = await callGemini(
        geminiKey,
        systemInstruction,
        params.history,
        params.message,
      );
      if (res) {
        return {
          reply: res.reply,
          provider: "gemini",
          model: res.model,
          latencyMs: Math.max(1, Date.now() - startedAt),
        };
      }
    }

    if (provider === "openai" && openaiKey) {
      const res = await callOpenAI(
        openaiKey,
        systemInstruction,
        params.history,
        params.message,
      );
      if (res) {
        return {
          reply: res.reply,
          provider: "openai",
          model: res.model,
          latencyMs: Math.max(1, Date.now() - startedAt),
        };
      }
    }
  }

  return null;
}
