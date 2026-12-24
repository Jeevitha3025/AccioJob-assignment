export interface ToolResult { ok: boolean; data: any }
export interface Usage { inputTokens: number; outputTokens: number }
export interface Turn {
  role: "user" | "assistant";
  text: string;
}
export interface PlannerContext {
  message: string;
  history: Turn[];
  system: string;
  tools: { name: string; description?: string; inputSchema: unknown }[];
  call(name: string, args: Record<string, unknown>): Promise<ToolResult>;
  say(text: string): void;
}
export type Planner = (ctx: PlannerContext) => Promise<Usage>;
