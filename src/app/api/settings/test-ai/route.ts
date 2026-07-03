import { NextResponse } from "next/server";
import { generateText } from "ai";
import { getConfiguredModel } from "@/lib/ai/provider";

export async function POST() {
  try {
    const { model, modelId } = await getConfiguredModel();
    const result = await generateText({
      model,
      prompt: "Reply with the single word: ok",
    });
    return NextResponse.json({
      ok: true,
      modelId,
      sample: result.text.slice(0, 50),
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : "Unknown error";
    return NextResponse.json({ ok: false, error: message }, { status: 200 });
  }
}
