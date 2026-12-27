// Group orders: friends add to a shared link, only the host can order. Kept apart from the personal cart and MCP tools.
import { createHash, randomBytes, randomUUID } from "node:crypto";
import type { Catalog } from "./catalog.ts";
import { config } from "./config.ts";
import type { Db, Query } from "./db.ts";
import { dishViolation, distanceKm, etaMinutes, isOpen } from "./guard.ts";
import { discountOn, offerFor } from "./offers.ts";
import { AppError, type Diet, type User } from "./types.ts";

export interface Member { key: string; name: string; diet: Diet; allergens: string[] }
const LINK_HOURS = 3;

export function groupService(db: Db, catalog: Catalog) {
  async function load(id: string, q: Query = db.q, lock = false) {
    const [group] = await q(
      `select * from groups where id = $1 and created_at > now() - interval '${LINK_HOURS} hours'${lock ? " for update" : ""}`, [id]);
    if (!group) throw new AppError("not_found", "This group link is invalid or has expired", 404);
    return group;
  }

  async function lines(id: string, q: Query = db.q) {
    const rows = await q("select * from group_items where group_id = $1 order by member_name, member_key, dish_id", [id]);
    return rows.map((r) => {
      const d = catalog.dishById.get(r.dish_id)!;
      return {
        dish_id: d.id, name: d.name, veg_type: d.veg_type, qty: r.qty as number, price: d.price, line_total: d.price * r.qty,
        member: r.member_name as string, member_key: r.member_key as string,
      };
    });
  }

  function totals(restaurantId: string, items: { line_total: number }[]) {
    const subtotal = items.reduce((s, i) => s + i.line_total, 0);
    const offer = offerFor(restaurantId);
    const discount = discountOn(offer, subtotal);
    return { subtotal, discount, total: subtotal - discount, offer: offer?.label ?? null };
  }

  async function create(host: User, restaurantId: string) {
    const r = catalog.restaurantById.get(restaurantId);
    if (!r || r.city !== host.city) throw new AppError("out_of_area", "That restaurant does not deliver to you", 422);
    if (!isOpen(r)) throw new AppError("restaurant_closed", `${r.name} is closed and cannot take orders`, 422);
    const id = randomBytes(12).toString("base64url");
    await db.q("insert into groups (id, host_id, restaurant_id) values ($1,$2,$3)", [id, host.id, restaurantId]);
    return { id };
  }

  /** What anyone holding the link may see. No address or contact details. */
  async function view(id: string, viewer: User | null, member: Member | null) {
    const group = await load(id);
    const r = catalog.restaurantById.get(group.restaurant_id)!;
    const items = await lines(id);
    const [host] = await db.q("select name from users where id = $1", [group.host_id]);
    const dishes = catalog.dishes
      .filter((d) => d.restaurant_id === r.id && (!member || !dishViolation(d, member)))
      .map((d) => ({ dish_id: d.id, name: d.name, price: d.price, veg_type: d.veg_type, allergens: d.allergens }));
    return {
      id, status: group.status as string, order_id: viewer?.id === group.host_id ? (group.order_id as string | null) : null,
      restaurant_name: r.name, host_name: (host.name as string) || "A friend", is_host: viewer?.id === group.host_id, dishes,
      items: items.map(({ member_key, ...i }) => ({ ...i, mine: member_key === member?.key })), ...totals(r.id, items),
    };
  }

  async function setItem(id: string, member: Member, dishId: string, qty: number) {
    await db.tx(async (q) => {
      const group = await load(id, q, true);
      if (group.status !== "open") throw new AppError("group_closed", "This group order has already been placed", 409);
      if (qty === 0) {
        await q("delete from group_items where group_id=$1 and member_key=$2 and dish_id=$3", [id, member.key, dishId]);
        return;
      }
      const dish = catalog.dishById.get(dishId);
      if (!dish || dish.restaurant_id !== group.restaurant_id) throw new AppError("not_found", "That dish is not on this menu", 404);
      const reason = dishViolation(dish, member);
      if (reason) throw new AppError("blocked_by_profile", `${dish.name} ${reason}, so it was not added.`, 422);
      const [{ n }] = await q("select count(*)::int as n from group_items where group_id = $1", [id]);
      if (n >= 60) throw new AppError("group_full", "This group order is full", 409);
      await q(`insert into group_items values ($1,$2,$3,$4,$5)
               on conflict (group_id, member_key, dish_id) do update set qty = $5, member_name = $3`,
        [id, member.key, member.name, dishId, qty]);
    });
  }

  const hash = (items: { dish_id: string; qty: number; price: number; member_key: string }[], address: string) =>
    createHash("sha256").update(JSON.stringify(["group", items.map((i) => [i.member_key, i.dish_id, i.qty, i.price]), address])).digest("hex");

  async function ready(host: User, id: string, q: Query, lock = false) {
    const group = await load(id, q, lock);
    if (group.host_id !== host.id) throw new AppError("forbidden", "Only the host can place this order", 403);
    if (group.status !== "open") throw new AppError("group_closed", "This group order has already been placed", 409);
    const items = await lines(id, q);
    const r = catalog.restaurantById.get(group.restaurant_id)!;
    if (!items.length) throw new AppError("empty_cart", "Nobody has added anything yet", 422);
    if (!isOpen(r)) throw new AppError("restaurant_closed", `${r.name} is closed and cannot take orders`, 422);
    if (!host.address.trim()) throw new AppError("no_address", "Add a delivery address to your profile first", 422);
    const prep = Math.max(...items.map((i) => catalog.dishById.get(i.dish_id)!.prep_minutes));
    return { r, items, ...totals(r.id, items), eta_minutes: etaMinutes(prep, distanceKm(r, host)) };
  }

  async function preview(host: User, id: string) {
    const g = await ready(host, id, db.q);
    const confirmation = `conf_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
    const expires = new Date(Date.now() + config.confirmationTtlMs);
    await db.q("insert into confirmations values ($1,$2,$3,$4,$5,null)", [confirmation, host.id, hash(g.items, host.address), g.total, expires]);
    return {
      confirmation_id: confirmation, total: g.total, subtotal: g.subtotal, discount: g.discount,
      eta_minutes: g.eta_minutes, requires_extra_confirmation: g.subtotal > config.highValue,
    };
  }

  async function place(host: User, id: string, confirmation: string, confirmHighValue: boolean) {
    return db.tx(async (q) => {
      const g = await ready(host, id, q, true);
      const [conf] = await q(
        `update confirmations set used_at = now() where id = $1 and user_id = $2 and used_at is null and expires_at > now()
         returning cart_hash`, [confirmation, host.id]);
      if (!conf) throw new AppError("invalid_confirmation", "That preview is invalid or expired. Review the order again.", 409);
      if (conf.cart_hash !== hash(g.items, host.address)) throw new AppError("cart_changed", "Someone changed the order. Review it again.", 409);
      if (g.subtotal > config.highValue && !confirmHighValue) {
        throw new AppError("high_value_unconfirmed", `The order is above ₹${config.highValue}. Confirm once more.`, 409);
      }
      const orderId = `ord_${randomUUID().replaceAll("-", "").slice(0, 16)}`;
      const items = g.items.map((i) => ({
        dish_id: i.dish_id, name: `${i.name} (for ${i.member})`, qty: i.qty, price: i.price, line_total: i.line_total, veg_type: i.veg_type,
      }));
      await q(`insert into orders (id, user_id, restaurant_id, items, total, status, eta_minutes, address, discount)
               values ($1,$2,$3,$4::jsonb,$5,'PLACED',$6,$7,$8)`,
        [orderId, host.id, g.r.id, JSON.stringify(items), g.total, g.eta_minutes, host.address, g.discount]);
      await q("update groups set status = 'placed', order_id = $2 where id = $1", [id, orderId]);
      return { order_id: orderId };
    });
  }

  return { create, view, setItem, preview, place };
}
