import { InventoryItem } from "../types";

export const getInventoryInsights = async (items: InventoryItem[]): Promise<string> => {
  try {
    const response = await fetch("/api/gemini/insights", {
      method: "POST",
      headers: {
        "Content-Type": "application/json",
      },
      body: JSON.stringify({ items }),
    });

    const data = await response.json().catch(() => null);
    if (!response.ok) {
      throw new Error(data?.error || `Request failed with status ${response.status}`);
    }

    return typeof data?.text === "string" && data.text.trim()
      ? data.text
      : "無法獲取建議";
  } catch (error) {
    console.error("Gemini Error:", error);
    return "AI 助理暫時無法提供建議，請檢查您的庫存警示。";
  }
};
