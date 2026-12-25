// Tool-calling loop against any OpenAI-compatible chat completions API (Gemini, Groq, OpenRouter).
import { config } from "../config.ts";
import type { Planner, Usage } from "./types.ts";

interface ToolCall { id: string; type: "function"; function: { name: string; arguments: string }; extra_content?: unknown }

/** LLM_MODEL may list several models. A busy, rate-limited or slow one hands over to the next. */
async function request(messages: unknown[], tools: unknown[]) {
  const { apiKey, baseUrl, model } = config.llm;
  let failure = new Error("No model configured");
  for (const name of model.split(",")) {
    try {
      const res = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${apiKey}` },
        body: JSON.stringify({ model: name.trim(), messages, tools, temperature: 0.2, stream: true, stream_options: { include_usage: true } }),
        signal: AbortSignal.timeout(20_000),
      });
      if (res.ok) return res;
      failure = new Error(`LLM ${name} ${res.status}: ${(await res.text()).slice(0, 300)}`);
      if (res.status < 429) break; // a bad request will not get better on another model
    } catch (e) {
      failure = e as Error;
    }
  }
  throw failure;
}

async function completion(messages: unknown[], tools: unknown[], onText: (t: string) => void) {
  const res = await request(messages, tools);
  let buffer = "", text = "";
  const calls: ToolCall[] = [];
  const usage: Usage = { inputTokens: 0, outputTokens: 0 };
  const decoder = new TextDecoder();
  for await (const chunk of res.body as any as AsyncIterable<Uint8Array>) {
    buffer += decoder.decode(chunk, { stream: true });
    const lines = buffer.split("\n");
    buffer = lines.pop()!;
    for (const line of lines) {
      if (!line.startsWith("data:") || line.includes("[DONE]")) continue;
      const json = JSON.parse(line.slice(5));
      if (json.usage) {
        usage.inputTokens = json.usage.prompt_tokens ?? 0;
        usage.outputTokens = json.usage.completion_tokens ?? 0;
      }
      const delta = json.choices?.[0]?.delta;
      if (!delta) continue;
      if (delta.content) { text += delta.content; onText(delta.content); }
      for (const [i, part] of (delta.tool_calls ?? []).entries()) {
        // Some providers omit `index` and send each call whole.
        const index = part.index ?? (part.id ? calls.length : i);
        const call = (calls[index] ??= { id: part.id ?? `call_${index}`, type: "function", function: { name: "", arguments: "" } });
        if (part.function?.name) call.function.name = part.function.name;
        call.function.arguments += part.function?.arguments ?? "";
        if (part.extra_content) call.extra_content = part.extra_content; // Gemini thought signatures must be echoed back
      }
    }
  }
  return { text, calls: calls.filter(Boolean), usage };
}

export const llmPlanner: Planner = async (ctx) => {
  const messages: any[] = [
    { role: "system", content: ctx.system },
    ...ctx.history.map((t) => ({ role: t.role, content: t.text })),
    { role: "user", content: ctx.message },
  ];
  const tools = ctx.tools.map((t) => ({ type: "function", function: { name: t.name, description: t.description, parameters: t.inputSchema } }));
  const total: Usage = { inputTokens: 0, outputTokens: 0 };
  for (let step = 0; step < 8; step++) {
    const { text, calls, usage } = await completion(messages, tools, ctx.say);
    total.inputTokens += usage.inputTokens;
    total.outputTokens += usage.outputTokens;
    if (!calls.length) return total;
    messages.push({ role: "assistant", content: text || null, tool_calls: calls });
    for (const call of calls) {
      let result;
      try {
        result = await ctx.call(call.function.name, JSON.parse(call.function.arguments || "{}"));
      } catch (e) {
        result = { ok: false, data: { error: { message: `Bad tool call: ${(e as Error).message}` } } };
      }
      messages.push({ role: "tool", tool_call_id: call.id, content: JSON.stringify(result.data).slice(0, 8000) });
    }
  }
  ctx.say("I could not finish that. Could you say it another way?");
  return total;
};
