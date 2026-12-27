import { offerFor } from "../offers.ts";
import type { ToolResult } from "./types.ts";
// Setup questions get fixed answers from code: the model cannot invent settings, and no key is printed in chat.
const ASKS = /\b(mcp|bearer token)\b|\b(connect|set ?up|install|link)\b.*\b(claude|cursor|inspector|chatgpt|assistant|ai app)\b|\b(claude|cursor|inspector)\b.*\b(connect|set ?up|install|kaise)\b/i;

const STEPS: Record<string, string[]> = {
  "Claude Desktop": ["Install Node.js and Claude Desktop.", "In Claude Desktop open Settings, Developer, Edit Config.",
    "Paste the config from the Connect page and save.", "Quit Claude Desktop completely and open it again."],
  Cursor: ["Install Cursor and open a folder.", "Create .cursor/mcp.json in it.", "Paste the config from the Connect page and save.",
    "Check that twiggy is on under Settings, MCP."],
  "MCP Inspector": ["Install Node.js.", "Open Terminal or PowerShell.", "Paste the command from the Connect page and press Enter.",
    "You should see 8 tools."],
};

export function connectionHelp(message: string): string | null {
  if (!ASKS.test(message)) return null;
  const name = /cursor/i.test(message) ? "Cursor" : /inspector/i.test(message) ? "MCP Inspector" : /claude/i.test(message) ? "Claude Desktop" : null;
  const intro = "You can order from another assistant through MCP, with the same diet and allergen checks.";
  if (!name) {
    return `${intro}\n\n1. Open the Connect page and press "Create my key".\n2. Pick your app: Claude Desktop, Cursor or MCP Inspector.\n3. Copy the settings shown there.\n\nWhich app do you use? I can walk you through it.`;
  }
  const steps = ['Open the Connect page and press "Create my key".', ...STEPS[name]];
  return `${intro}\n\n${name}:\n${steps.map((s, i) => `${i + 1}. ${s}`).join("\n")}\n\nKeep your key private and do not paste it into this chat.`;
}

type Call = (name: string, args: Record<string, unknown>) => Promise<ToolResult>;

// Questions about offers. A request to order something with an offer goes to the planner instead.
const OFFER_QUESTION = /^\s*(are there|is there|any|what|which|show( me)?( the)?|list|do you have|tell me|koi|why|how much)\b.*\b(offers?|discounts?|deals?|coupons?|save|saving)\b/i;
const PROBLEM = /\b(late|delayed|not (yet )?(arrived|delivered|received)|wrong (item|order|food|dish)|missing|refund|payment|problem|issue|complaint|help (me )?with (my )?order|can'?t (order|add|place)|not working)\b/i;

export async function orderSupport(message: string, call: Call): Promise<string | null> {
  if (OFFER_QUESTION.test(message) && !/\b(order|add|get me|buy)\b/i.test(message)) return offers(call);
  if (PROBLEM.test(message)) return problem(message, call);
  return null;
}

async function offers(call: Call) {
  const cart = (await call("view_cart", {})).data;
  const found: any[] = (await call("search_restaurants", { has_offer: true, limit: 4 })).data.restaurants ?? [];
  const lines: string[] = [];
  const mine = cart.restaurant_id ? offerFor(cart.restaurant_id) : null;
  if (cart.discount) lines.push(`Your cart already saves ₹${cart.discount}: ${cart.offer}.`);
  else if (mine) lines.push(`Add ₹${mine.min - cart.subtotal} more from ${cart.restaurant_name} to get: ${mine.label}.`);
  else if (cart.restaurant_id) lines.push(`${cart.restaurant_name} has no offer right now.`);
  lines.push(found.length
    ? `Offers near you:\n${found.map((r) => `• ${r.name}: ${r.offer}`).join("\n")}`
    : "I see no offers near you that fit your profile right now.");
  lines.push("Discounts apply automatically, with no coupon code. Tell me what you would like to eat from any of these.");
  return lines.join("\n\n");
}

async function problem(message: string, call: Call) {
  if (/refund|payment|wrong|missing/i.test(message)) {
    const last = await call("track_order", {});
    const order = last.ok ? `Your latest order is ${last.data.order_id} from ${last.data.restaurant_name}, ₹${last.data.total}. ` : "";
    return `${order}This is a demo, so no money is taken and I cannot issue refunds or replacements. In a live service, support would need that order id.`;
  }
  if (/can'?t (order|add|place)|not working/i.test(message)) {
    const cart = (await call("view_cart", {})).data;
    return `${cart.items.length ? `Your cart has ${cart.items.length} item(s) from ${cart.restaurant_name}.` : "Your cart is empty."}\n\nAn order can be blocked when:\n• a dish has your allergen or breaks your diet\n• the restaurant is closed\n• the cart holds another restaurant (ask me to start a new cart)\n• your profile has no delivery address\n• the preview expired after 5 minutes (ask me to preview again)\n\nTell me which dish or message you saw.`;
  }
  const last = await call("track_order", {});
  if (!last.ok) return "I cannot find an order on your account yet. Are you having trouble placing one? Tell me what happens.";
  const o = last.data;
  const status = o.status.replaceAll("_", " ").toLowerCase();
  const next = ["PLACED", "ACCEPTED"].includes(o.status) ? " You can still cancel it: say \"cancel my order\"."
    : ["DELIVERED", "CANCELLED"].includes(o.status) ? "" : " It is being handled and can no longer be cancelled.";
  const eta = o.minutes_left ? ` About ${o.minutes_left} minutes left.` : "";
  return `Your order from ${o.restaurant_name} (${o.order_id}) is ${status}.${eta}${next}`;
}
