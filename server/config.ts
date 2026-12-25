export const env = process.env;
export const config = {
  port: Number(env.PORT ?? 3000),
  databaseUrl: env.DATABASE_URL,
  dataDir: env.PGLITE_DIR ?? ".data/pg",
  publicUrl: env.PUBLIC_URL || undefined,
  confirmationTtlMs: Number(env.CONFIRMATION_TTL_SECONDS ?? 300) * 1000,
  orderStepMs: Number(env.ORDER_STEP_SECONDS ?? 20) * 1000,
  highValue: 2000,
  enforceOpenHours: env.ENFORCE_OPEN_HOURS === "true",
  llm: {
    apiKey: env.LLM_API_KEY,
    baseUrl: env.LLM_BASE_URL ?? "https://generativelanguage.googleapis.com/v1beta/openai",
    model: env.LLM_MODEL ?? "gemini-3.5-flash-lite,gemini-3.1-flash-lite",
    priceIn: Number(env.LLM_PRICE_IN ?? 0),
    priceOut: Number(env.LLM_PRICE_OUT ?? 0),
  },
};
