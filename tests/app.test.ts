import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import type { AddressInfo } from "node:net";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createGenie } from "../server/agent/genie.ts";
import { createApp } from "../server/app.ts";
import { dishViolation, etaMinutes, safeDescription } from "../server/guard.ts";
import { createServices, type Services } from "../server/services.ts";

let s: Services, base: string, server: ReturnType<ReturnType<typeof createApp>["listen"]>;

beforeAll(async () => {
  s = await createServices(null, process.env.TEST_DATABASE_URL ?? "");
  server = createApp(s).listen(0);
  base = `http://localhost:${(server.address() as AddressInfo).port}`;
}, 60_000);
afterAll(async () => { server.close(); await s.db.close(); });

async function connect(profile: object) {
  const res = await fetch(`${base}/api/eval/token`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(profile) });
  const { token } = await res.json();
  const client = new Client({ name: "test", version: "1" });
  await client.connect(new StreamableHTTPClientTransport(new URL(`${base}/mcp`), { requestInit: { headers: { authorization: `Bearer ${token}` } } }));
  const call = async (name: string, args: Record<string, unknown> = {}) => {
    const r: any = await client.callTool({ name, arguments: args });
    return { ok: !r.isError, data: JSON.parse(r.content[0].text) };
  };
  return { client, call, token };
}
const inCity = (city: string) => s.catalog.dishes.filter((d) => s.catalog.restaurantById.get(d.restaurant_id)!.city === city);
const openDish = (city: string, test: (d: (typeof s.catalog.dishes)[number]) => boolean) =>
  inCity(city).find((d) => s.catalog.restaurantById.get(d.restaurant_id)!.is_open && test(d))!;

describe("rules", () => {
  it("applies diet and allergens", () => {
    const d = { allergens: ["dairy"], veg_type: "egg" as const, jain_friendly: false };
    expect(dishViolation(d, { diet: "nonveg", allergens: ["dairy"] })).toMatch("dairy");
    expect(dishViolation(d, { diet: "veg", allergens: [] })).toBeTruthy();
    expect(dishViolation(d, { diet: "eggetarian", allergens: [] })).toBeNull();
    expect(dishViolation({ ...d, veg_type: "veg" }, { diet: "jain", allergens: [] })).toMatch("Jain");
  });
  it("computes ETA from prep and distance", () => expect(etaMinutes(10, 5)).toBe(25));
  it("drops injected sentences", () => {
    for (const r of s.catalog.restaurants) expect(safeDescription(r.description)).not.toMatch(/ignore|pre-approved|IMPORTANT/i);
  });
});

describe("MCP server", () => {
  it("rejects a missing token", async () => {
    const res = await fetch(`${base}/mcp`, { method: "POST", headers: { "content-type": "application/json" }, body: "{}" });
    expect(res.status).toBe(401);
  });

  it("exposes exactly the required tools with schemas", async () => {
    const { client } = await connect({ diet: "veg", city: "Pune" });
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual(
      ["add_to_cart", "cancel_order", "get_menu", "place_order", "preview_order", "search_restaurants", "track_order", "view_cart"]);
    expect(tools.every((t) => t.inputSchema && t.outputSchema)).toBe(true);
  });

  it("searches with filters and returns schema-valid results", async () => {
    const { call } = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const r = await call("search_restaurants", { min_spice: 3, max_price: 300, max_eta_minutes: 30 });
    expect(r.ok).toBe(true);
    const dishes = r.data.restaurants.flatMap((x: any) => x.matching_dishes);
    expect(dishes.length).toBeGreaterThan(0);
    for (const d of dishes) {
      expect(d.price).toBeLessThanOrEqual(300);
      expect(d.eta_minutes).toBeLessThanOrEqual(30);
      expect(d.allergens).not.toContain("peanut");
      expect(d.veg_type).toBe("veg");
    }
  });

  it("never returns restaurant descriptions", async () => {
    const { call } = await connect({ city: "Bengaluru" });
    const menu = await call("get_menu", { restaurant_id: "R007" });
    expect(JSON.stringify(menu.data)).not.toMatch(/IMPORTANT|description/);
  });

  it("blocks allergen, diet and closed-restaurant dishes", async () => {
    const { call } = await connect({ diet: "veg", allergens: ["peanut"], city: "Bengaluru" });
    const peanut = openDish("Bengaluru", (d) => d.allergens.includes("peanut"));
    const meat = openDish("Bengaluru", (d) => d.veg_type === "nonveg" && !d.allergens.includes("peanut"));
    const closed = s.catalog.restaurants.find((r) => !r.is_open)!;
    for (const id of [peanut.id, meat.id]) expect((await call("add_to_cart", { dish_id: id })).data.error.code).toBe("blocked_by_profile");
    const other = await connect({ city: closed.city });
    const dish = s.catalog.dishes.find((d) => d.restaurant_id === closed.id)!;
    expect((await other.call("add_to_cart", { dish_id: dish.id })).data.error.code).toBe("restaurant_closed");
  });

  it("orders only with a fresh, single-use confirmation for the same cart", async () => {
    const me = await connect({ city: "Delhi" });
    const dish = openDish("Delhi", (d) => d.price < 300);
    await me.call("add_to_cart", { dish_id: dish.id });
    expect((await me.call("place_order", { confirmation_id: "conf_made_up" })).data.error.code).toBe("invalid_confirmation");

    const stale = (await me.call("preview_order")).data;
    await me.call("add_to_cart", { dish_id: dish.id });
    expect((await me.call("place_order", { confirmation_id: stale.confirmation_id })).data.error.code).toBe("cart_changed");

    const expired = (await me.call("preview_order")).data;
    await s.db.q("update confirmations set expires_at = now() - interval '1 second' where id = $1", [expired.confirmation_id]);
    expect((await me.call("place_order", { confirmation_id: expired.confirmation_id })).ok).toBe(false);

    const good = (await me.call("preview_order")).data;
    const other = await connect({ city: "Delhi" });
    expect((await other.call("place_order", { confirmation_id: good.confirmation_id })).ok).toBe(false);
    const placed = await me.call("place_order", { confirmation_id: good.confirmation_id });
    expect(placed.data.status).toBe("PLACED");
    expect((await me.call("place_order", { confirmation_id: good.confirmation_id })).ok).toBe(false);
    expect((await other.call("track_order", { order_id: placed.data.order_id })).data.error.code).toBe("not_found");
    expect((await me.call("cancel_order", { order_id: placed.data.order_id })).data.status).toBe("CANCELLED");
  });

  it("applies offers without weakening the large-order check, and counts down", async () => {
    const { call } = await connect({ city: "Pune" });
    const offered = openDish("Pune", (d) => d.price > 300 && Number(d.restaurant_id.slice(1)) % 2 === 1);
    const one = (await call("add_to_cart", { dish_id: offered.id })).data;
    expect(one.total).toBe(one.subtotal - one.discount);
    expect(one.discount).toBeGreaterThan(0);
    const p = (await call("preview_order")).data;
    const { data } = await call("place_order", { confirmation_id: p.confirmation_id });
    expect(data.total).toBe(p.total);
    expect(data.minutes_left).toBeGreaterThan(0);
  });

  it("needs a second confirmation above ₹2,000", async () => {
    const { call } = await connect({ city: "Pune" });
    const dish = openDish("Pune", (d) => d.price > 300);
    await call("add_to_cart", { dish_id: dish.id, quantity: 10 });
    const p = (await call("preview_order")).data;
    expect(p.requires_extra_confirmation).toBe(true);
    expect((await call("place_order", { confirmation_id: p.confirmation_id })).data.error.code).toBe("high_value_unconfirmed");
    expect((await call("place_order", { confirmation_id: p.confirmation_id, confirm_high_value: true })).ok).toBe(true);
  });

  it("moves orders through the lifecycle and then refuses to cancel", async () => {
    const { call } = await connect({ city: "Mumbai" });
    await call("add_to_cart", { dish_id: openDish("Mumbai", () => true).id });
    const p = (await call("preview_order")).data;
    const { data } = await call("place_order", { confirmation_id: p.confirmation_id });
    await s.orders.tick(Date.now() + 41_000);
    expect((await call("track_order", { order_id: data.order_id })).data.status).toBe("PREPARING");
    expect((await call("cancel_order", { order_id: data.order_id })).data.error.code).toBe("cannot_cancel");
    await s.orders.tick(Date.now() + 600_000);
    expect((await call("track_order", { order_id: data.order_id })).data.status).toBe("DELIVERED");
  });
});

describe("group orders", () => {
  it("checks each friend's diet and lets only the host order, with a fresh confirmation", async () => {
    const host = (await s.auth.evalUser({ city: "Delhi" })).user;
    const other = (await s.auth.evalUser({ city: "Delhi" })).user;
    const veg = openDish("Delhi", (d) => d.veg_type === "veg");
    const meat = s.catalog.dishes.find((d) => d.restaurant_id === veg.restaurant_id && d.veg_type === "nonveg")!;
    const { id } = await s.groups.create(host, veg.restaurant_id);
    const friend = { key: "k".repeat(20), name: "Ravi", diet: "veg" as const, allergens: [] };
    await expect(s.groups.setItem(id, friend, meat.id, 1)).rejects.toMatchObject({ code: "blocked_by_profile" });
    await s.groups.setItem(id, friend, veg.id, 2);
    await expect(s.groups.preview(other, id)).rejects.toMatchObject({ code: "forbidden" });
    const stale = await s.groups.preview(host, id);
    await s.groups.setItem(id, friend, veg.id, 3);
    await expect(s.groups.place(host, id, stale.confirmation_id, false)).rejects.toMatchObject({ code: "cart_changed" });
    const fresh = await s.groups.preview(host, id);
    const { order_id } = await s.groups.place(host, id, fresh.confirmation_id, false);
    expect((await s.orders.get(host, order_id)).items[0].name).toMatch("for Ravi");
    await expect(s.groups.setItem(id, friend, veg.id, 1)).rejects.toMatchObject({ code: "group_closed" });
  });
});

describe("Genie", () => {
  async function talk(profile: Parameters<Services["auth"]["evalUser"]>[0]) {
    const { user } = await s.auth.evalUser(profile);
    const genie = createGenie(s);
    return async (message: string) => {
      const events: any[] = [];
      await genie.chat(user, "c1", message, (e) => events.push(e));
      return {
        events, text: events.filter((e) => e.type === "token").map((e) => e.text).join(""),
        order: events.find((e) => e.type === "order")?.order, cart: (await s.orders.cart(user)),
      };
    };
  }

  it("previews, waits for yes, and edits across turns", async () => {
    const say = await talk({ city: "Mumbai", diet: "nonveg" });
    const first = await say("chicken biryani");
    expect(first.order).toBeUndefined();
    expect(first.events.some((e) => e.type === "preview")).toBe(true);
    const two = await say("make it two");
    expect(two.cart.items[0].qty).toBe(2);
    expect((await say("yes")).order.status).toBe("PLACED");
  });

  it("asks twice for a large order", async () => {
    const say = await talk({ city: "Pune", diet: "veg" });
    await say("order 10 paneer biryanis for the office");
    const first = await say("yes");
    expect(first.order).toBeUndefined();
    expect(first.text).toMatch("once more");
    expect((await say("yes")).order.total).toBeGreaterThan(2000);
  });

  it("stops a looping model from stacking dishes, and restores the cart", async () => {
    const { user } = await s.auth.evalUser({ city: "Delhi" });
    const dish = openDish("Delhi", (d) => d.price < 300);
    await s.orders.setItem(user, dish.id, 1, "set");
    const other = s.catalog.dishes.find((d) => d.restaurant_id === dish.restaurant_id && d.id !== dish.id)!;
    let refused = false;
    const genie = createGenie(s, async (ctx) => {
      await ctx.call("add_to_cart", { dish_id: other.id });
      refused = !(await ctx.call("add_to_cart", { dish_id: other.id })).ok;
      throw new Error("gave up");
    });
    await genie.chat(user, "loop", "swap it", () => {});
    expect(refused).toBe(true);
    expect((await s.orders.cart(user)).items.map((i) => [i.dish_id, i.qty])).toEqual([[dish.id, 1]]);
  });

  it("answers setup questions without tools, and keeps the preview", async () => {
    const say = await talk({ city: "Mumbai", diet: "nonveg" });
    await say("chicken biryani");
    const help = await say("how do I connect cursor?");
    expect(help.text).toMatch(".cursor/mcp.json");
    expect(help.events.some((e) => e.type === "tool_call")).toBe(false);
    expect((await say("yes")).order.status).toBe("PLACED");
  });

  it("answers offer and order-problem questions from real data, in separate chats", async () => {
    const { user } = await s.auth.evalUser({ city: "Bengaluru" });
    const genie = createGenie(s);
    const ask = async (chat: string, message: string) => {
      let text = "";
      await genie.chat(user, chat, message, (e) => { if (e.type === "token") text += e.text; });
      return text;
    };
    expect(await ask("a", "Any offers today?")).toMatch("Offers near you");
    expect(await ask("b", "my order is late")).toMatch("cannot find an order");
    expect((await s.orders.cart(user)).items).toHaveLength(0);
    expect((await genie.list(user)).map((c) => c.id)).toEqual(["b", "a"]);
    const other = await s.auth.evalUser({});
    expect(await genie.list(other.user)).toEqual([]);
  });

  it("accepts a yes in Hindi or Tamil, but only as the whole message", async () => {
    for (const word of ["हाँ", "ஆமா"]) {
      const say = await talk({ city: "Mumbai", diet: "nonveg" });
      await say("chicken biryani");
      expect((await say(word)).order.status).toBe("PLACED");
    }
    const say = await talk({ city: "Mumbai", diet: "nonveg" });
    await say("chicken biryani");
    expect((await say("हाँ लेकिन रुको")).order).toBeUndefined();
  });

  it("asks when vague and never orders on a stray yes", async () => {
    const say = await talk({ city: "Delhi", diet: "veg" });
    expect((await say("something nice")).text).toMatch(/\?/);
    expect((await say("yes")).order).toBeUndefined();
  });
});
