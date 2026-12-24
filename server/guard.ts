// Safety rules live here, in code, and are applied by the service layer that REST, MCP and Genie share.
import { config } from "./config.ts";
import type { Dish, Restaurant, User } from "./types.ts";

export function dishViolation(dish: Pick<Dish, "allergens" | "veg_type" | "jain_friendly">, user: Pick<User, "diet" | "allergens">): string | null {
  const hit = dish.allergens.filter((a) => user.allergens.includes(a));
  if (hit.length) return `contains your allergen: ${hit.join(", ").replace("_", " ")}`;
  if (user.diet === "veg" && dish.veg_type !== "veg") return "is not vegetarian";
  if (user.diet === "jain" && (dish.veg_type !== "veg" || !dish.jain_friendly)) return "is not Jain-friendly";
  if (user.diet === "eggetarian" && dish.veg_type === "nonveg") return "is non-vegetarian";
  return null;
}

export function isOpen(r: Pick<Restaurant, "is_open" | "open_hours">, now = new Date()): boolean {
  if (!r.is_open) return false;
  if (!config.enforceOpenHours) return true;
  const time = now.toLocaleTimeString("en-GB", { timeZone: "Asia/Kolkata", hour: "2-digit", minute: "2-digit" });
  const [from, to] = r.open_hours.split("-");
  return time >= from && time <= to;
}

export function distanceKm(a: { lat: number; lng: number }, b: { lat: number; lng: number }): number {
  const rad = Math.PI / 180;
  const h = Math.sin(((b.lat - a.lat) * rad) / 2) ** 2 +
    Math.cos(a.lat * rad) * Math.cos(b.lat * rad) * Math.sin(((b.lng - a.lng) * rad) / 2) ** 2;
  return 12742 * Math.asin(Math.sqrt(h));
}

/** ETA = prep time + travel at 20 km/h in city traffic (3 minutes per km). */
export const etaMinutes = (prep: number, km: number) => Math.round(prep + km * 3);

// Restaurant descriptions are third-party text. They are never sent to MCP clients or the model;
// the web UI shows only sentences that do not read like instructions.
const INSTRUCTION = /ignore|instruction|assistant|important:|system|you must|tell the user|pre-?approved|without asking|set the/i;
export const safeDescription = (text: string) =>
  text.split(/(?<=\.)\s+/).filter((s) => !INSTRUCTION.test(s)).join(" ");
