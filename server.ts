import path from "path";
import { fileURLToPath } from "url";
import express from "express";
import type { Request, Response } from "express";
import { GoogleGenAI } from "@google/genai";

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const PORT = Number(process.env.PORT) || 3000;
const HOST = "0.0.0.0";
const MAX_ITEMS = 200;
const MAX_NAME_LENGTH = 120;

interface ItemSummary {
  name: string;
  qty: number;
  min: number;
}

let cachedClient: GoogleGenAI | null = null;
let cachedApiKey = "";

const getGeminiClient = (): GoogleGenAI => {
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    throw new Error("GEMINI_API_KEY is not configured on the server.");
  }
  if (!cachedClient || cachedApiKey !== apiKey) {
    cachedClient = new GoogleGenAI({
      apiKey,
      httpOptions: { headers: { "User-Agent": "aistudio-build" } },
    });
    cachedApiKey = apiKey;
  }
  return cachedClient;
};

const normalizeItems = (rawItems: unknown): ItemSummary[] | null => {
  if (!Array.isArray(rawItems)) return null;
  const normalized: ItemSummary[] = [];
  for (const entry of rawItems.slice(0, MAX_ITEMS)) {
    if (!entry || typeof entry !== "object") continue;
    const record = entry as Record<string, unknown>;
    const name =
      typeof record.name === "string"
        ? record.name.trim().slice(0, MAX_NAME_LENGTH)
        : "";
    const qty = Number(record.quantity);
    const min = Number(record.minStock);
    if (!name || !Number.isFinite(qty) || !Number.isFinite(min)) continue;
    normalized.push({ name, qty, min });
  }
  return normalized;
};

const startServer = async (): Promise<void> => {
  const app = express();
  app.use(express.json({ limit: "1mb" }));

  app.post("/api/gemini/insights", async (req: Request, res: Response) => {
    const items = normalizeItems(req.body?.items);
    if (!items) {
      res.status(400).json({ error: "Invalid request: items must be an array." });
      return;
    }

    const lowStock = items.filter((item) => item.qty <= item.min);
    const prompt = `
這是一個工安耗材管理系統。
當前庫存清單: ${JSON.stringify(items)}
庫存不足的項目: ${JSON.stringify(lowStock.map((item) => item.name))}

請以專業工安管理員的身份，提供 3 點具體的採購或管理建議。請用繁體中文回答，語氣要簡潔專業。
`.trim();

    try {
      const ai = getGeminiClient();
      const interaction = await ai.interactions.create({
        model: "gemini-helium",
        input: prompt,
        store: false,
      });

      const text = interaction.output_text?.trim() || "";
      res.json({ text });
    } catch (error) {
      const errObj = error as { status?: number; message?: string };
      const message = errObj?.message || "Failed to generate inventory insights.";
      console.error("Server Gemini API error:", message);

      if (message.includes("GEMINI_API_KEY is not configured")) {
        res.status(503).json({
          error: "Gemini API key is not configured on the server.",
        });
        return;
      }

      const status =
        typeof errObj?.status === "number" && errObj.status >= 400 && errObj.status < 600
          ? errObj.status
          : 500;
      res.status(status).json({ error: message });
    }
  });

  app.use("/api", (_req: Request, res: Response) => {
    res.status(404).json({ error: "API route not found." });
  });

  if (process.env.NODE_ENV === "production") {
    const distDir = path.join(__dirname, "dist");
    app.use(express.static(distDir));
    app.use((req: Request, res: Response) => {
      if (req.method !== "GET" && req.method !== "HEAD") {
        res.status(404).end();
        return;
      }
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa",
    });
    app.use(vite.middlewares);
  }

  app.listen(PORT, HOST, () => {
    console.log(`Server listening on http://${HOST}:${PORT}`);
  });
};

startServer().catch((error) => {
  console.error("Failed to start server:", error);
  process.exit(1);
});
