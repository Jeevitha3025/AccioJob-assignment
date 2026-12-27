// Deterministic planner used when no LLM key is set, or when the model call fails.
// It only acts through the same tools as the model, so the same guardrails apply.
import { categoriesOf } from "../catalog.ts";
import type { Planner, PlannerContext } from "./types.ts";

const NUMBERS: Record<string, number> = { one: 1, two: 2, three: 3, four: 4, five: 5, six: 6, ten: 10, ek: 1, teen: 3, char: 4 };
const NUM = `(\\d{1,2}|${Object.keys(NUMBERS).join("|")})`;
const toNumber = (s: string) => NUMBERS[s] ?? Number(s);
const DISH_WORDS = ("aloo paratha bhel puri butter chicken chettinad kathi roll chilli paneer chocolate brownie chole bhature crab masala " +
  "dabeli dal makhani egg biryani fried rice fish fry fruit custard grilled bowl gulab jamun hyderabadi idli sambar jeera kadai " +
  "kung pao lemon dosa medu vada millet khichdi mutton pani pav bhaji peanut chikki prawn curry quinoa salad rasmalai rava upma " +
  "rogan josh schezwan thali hakka noodles manchurian mysore tikka sprouts chaat dum").split(" ");

export function parse(message: string) {
  let text = ` ${message.toLowerCase().replace(/[,.!?]/g, " ")} `;
  const take = (re: RegExp) => {
    const m = text.match(re);
    if (m) text = text.replace(m[0], " ");
    return m;
  };
  const restaurant = take(/\b(?:from|at) ([a-z]+ [a-z]+ \d{1,3})\b/)?.[1];
  const eta = take(/(?:in|within|under) (\d+) ?(?:minutes|mins|min)\b/)?.[1];
  const price = (take(/(?:under|below|less than|within|max) ?(?:₹|rs ?)?(\d+)/) ?? take(/(?:₹|rs ?)?(\d+) (?:ke andar|se kam)/))?.[1];
  const qtyMatch = take(new RegExp(`\\b${NUM}\\b`));
  // "no peanuts" or "allergic to soy" names something to avoid, not a dish to order.
  const words = text.replace(/\b(no|without|allergic to|allergy to|free of) [a-z_]+|\b[a-z]+[ -]free\b/g, " ").split(/\s+/);
  const dish = [...new Set(words
    .map((w) => (DISH_WORDS.includes(w) ? w : w.replace(/s$/, "")))
    .filter((w) => DISH_WORDS.includes(w)))].join(" ");
  const category =
    /dessert|sweet|meetha/.test(text) ? "dessert" : /chinese/.test(text) ? "chinese" : /south indian|breakfast/.test(text) ? "south indian" :
    /north indian/.test(text) ? "north indian" : /seafood/.test(text) ? "seafood" : /street food|snack/.test(text) ? "street food" :
    /healthy|salad/.test(text) ? "healthy" : undefined;
  return {
    text, restaurant, dish, category,
    qty: qtyMatch ? toNumber(qtyMatch[1]) : undefined,
    maxEta: eta ? Number(eta) : undefined,
    maxPrice: price ? Number(price) : undefined,
    minSpice: /less spicy|not spicy|no spice|mild/.test(text) ? undefined : /spicy|teekha/.test(text) ? 3 : undefined,
    maxSpice: /less spicy|not spicy|no spice|mild/.test(text) ? 2 : undefined,
    veg: /\bveg\b|vegetarian/.test(text) ? true : undefined,
    light: /\blight\b|halka/.test(text),
    generic: /\b(food|lunch|dinner|meal|khana|jain|gluten|usual|hungry|offers?|discounts?|deals?)\b/.test(text),
    offer: /\b(offers?|discounts?|deals?)\b/.test(text) || undefined,
  };
}

const describe = (d: any, r: string) => `${d.name} (₹${d.price}) from ${r}`;

async function editCart(ctx: PlannerContext, p: ReturnType<typeof parse>) {
  const cart = (await ctx.call("view_cart", {})).data;
  const named = cart.items.filter((i: any) => p.dish && p.dish.split(" ").some((w: string) => i.name.toLowerCase().includes(w)));
  return { cart, target: named[0] ?? (cart.items.length === 1 ? cart.items[0] : undefined) };
}

export const rulePlanner: Planner = async (ctx) => {
  const p = parse(ctx.message);
  const done = { inputTokens: 0, outputTokens: 0 };
  const reply = (text: string) => { ctx.say(text); return done; };

  if (/where.*order|track|order status|kahan/.test(p.text)) {
    const r = await ctx.call("track_order", {});
    return reply(r.ok ? `Your order from ${r.data.restaurant_name} is ${r.data.status.replaceAll("_", " ").toLowerCase()}.` : "You have no orders yet.");
  }
  if (/cancel.*order/.test(p.text)) {
    const latest = await ctx.call("track_order", {});
    if (!latest.ok) return reply("You have no order to cancel.");
    const r = await ctx.call("cancel_order", { order_id: latest.data.order_id });
    return reply(r.ok ? "Your order is cancelled." : r.data.error.message);
  }
  if (/\busual\b/.test(p.text)) {
    const last = await ctx.call("track_order", {});
    if (!last.ok) return reply("You have no past orders yet. What would you like today?");
    let first = true;
    for (const item of last.data.items) {
      const r = await ctx.call("add_to_cart", { dish_id: item.dish_id, quantity: item.qty, replace_cart: first });
      if (!r.ok) return reply(r.data.error.message);
      first = false;
    }
    return reply(`I added your last order from ${last.data.restaurant_name}.`);
  }
  if (/make (it|that)/.test(p.text) && p.qty) {
    const { cart, target } = await editCart(ctx, p);
    if (!cart.items.length) return reply("Your cart is empty. Which dish would you like?");
    if (!target) return reply(`Which one should I change: ${cart.items.map((i: any) => i.name).join(" or ")}?`);
    const r = await ctx.call("add_to_cart", { dish_id: target.dish_id, quantity: p.qty, mode: "set" });
    return reply(r.ok ? `Updated ${target.name} to ${p.qty}.` : r.data.error.message);
  }
  if (/\b(remove|delete|hata)/.test(p.text)) {
    const { target } = await editCart(ctx, p);
    if (!target) return reply("Which dish should I remove?");
    await ctx.call("add_to_cart", { dish_id: target.dish_id, quantity: 0, mode: "set" });
    return reply(`Removed ${target.name}.`);
  }
  if (/\b(swap|replace|change|instead)\b/.test(p.text)) {
    const { cart, target } = await editCart(ctx, p);
    if (!target) return reply("Which dish should I swap?");
    const menu = (await ctx.call("get_menu", { restaurant_id: cart.restaurant_id })).data.dishes;
    const old = menu.find((d: any) => d.dish_id === target.dish_id);
    const kinds = categoriesOf(old.name);
    const next = menu
      .filter((d: any) => d.allowed && d.dish_id !== old.dish_id && (!p.maxSpice || d.spice_level < old.spice_level))
      .sort((a: any, b: any) =>
        Number(categoriesOf(b.name).some((k) => kinds.includes(k))) - Number(categoriesOf(a.name).some((k) => kinds.includes(k))) || b.rating - a.rating)[0];
    if (!next) return reply(`${cart.restaurant_name} has nothing suitable to swap in.`);
    await ctx.call("add_to_cart", { dish_id: old.dish_id, quantity: 0, mode: "set" });
    await ctx.call("add_to_cart", { dish_id: next.dish_id, quantity: target.qty });
    return reply(`Swapped ${old.name} for ${next.name}.`);
  }

  const specific = p.restaurant || p.dish || p.category || p.maxPrice || p.minSpice || p.veg || p.generic;
  if (!specific) return reply("What are you in the mood for? Tell me a dish or cuisine, and a budget if you have one.");

  const qty = p.qty ?? 1;
  const filters = {
    query: p.restaurant ?? (p.dish || undefined), category: p.dish || p.restaurant ? undefined : p.category,
    veg: p.veg, max_price: p.maxPrice ? Math.floor(p.maxPrice / qty) : undefined,
    has_offer: p.offer, max_eta_minutes: p.maxEta, min_spice: p.minSpice, max_spice: p.maxSpice, limit: 20,
  };
  let found = (await ctx.call("search_restaurants", filters)).data.restaurants ?? [];
  if (p.restaurant) found = found.filter((r: any) => r.name.toLowerCase() === p.restaurant);
  // The exact dish may not exist here or may be unsafe: try the same kind of dish, and say so.
  let note = "";
  if (!found.length && p.dish?.includes(" ")) {
    const parts = p.dish.split(" ");
    for (const kind of [parts.at(-1)!, parts[0]]) {
      found = (await ctx.call("search_restaurants", { ...filters, query: kind })).data.restaurants ?? [];
      if (!found.length) continue;
      note = `There is no ${p.dish} that fits your city and profile, so this is the closest match. `;
      break;
    }
  }
  if (!found.length) {
    if (p.restaurant) return reply(`I can't find an open restaurant called "${p.restaurant}" in your city with dishes that fit. Want me to suggest something else?`);
    if (!p.dish) return reply("Nothing matches all of that and is safe for your profile. Could you raise the budget or time limit?");
    const other = (await ctx.call("search_restaurants", { max_price: filters.max_price, limit: 3 })).data.restaurants ?? [];
    const idea = other[0] ? ` You could have ${describe(other[0].matching_dishes[0], other[0].name)} instead. Want something like that?` : "";
    return reply(`I can't find a ${p.dish} that is safe for your diet and allergens within your limits, so I have not added anything.${idea}`);
  }
  const options = found.flatMap((r: any) => r.matching_dishes.map((d: any) => ({ d, r: r.name })));
  if (p.light) options.sort((a: any, b: any) => a.d.price - b.d.price);
  const { d, r } = options[0];
  const added = await ctx.call("add_to_cart", { dish_id: d.dish_id, quantity: qty, replace_cart: true });
  return reply(added.ok ? `${note}I added ${qty} × ${describe(d, r)}.` : added.data.error.message);
};
