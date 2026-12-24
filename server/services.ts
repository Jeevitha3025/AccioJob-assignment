import { authService } from "./auth.ts";
import { loadCatalog } from "./catalog.ts";
import { openDb } from "./db.ts";
import { orderService } from "./orders.ts";

export async function createServices(dir?: string | null, url?: string) {
  const db = await openDb(dir, url);
  const catalog = await loadCatalog(db);
  return { db, catalog, auth: authService(db, catalog), orders: orderService(db, catalog) };
}
export type Services = Awaited<ReturnType<typeof createServices>>;
