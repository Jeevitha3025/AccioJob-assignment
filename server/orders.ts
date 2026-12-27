// Cart, confirmation and order rules.
import { EventEmitter } from "node:events";
import { createHash, randomUUID } from "node:crypto";
import type { Catalog } from "./catalog.ts";
import { config } from "./config.ts";
import type { Db, Query } from "./db.ts";
import { dishViolation, distanceKm, etaMinutes, isOpen } from "./guard.ts";
import { discountOn, offerFor } from "./offers.ts";
import { AppError, type User } from "./types.ts";

export const STATUSES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"] as const;
const short = (prefix: string) => `${prefix}_${randomUUID().replaceAll("-", "").slice(0, 16)}`;

export function orderService(db: Db, catalog: Catalog) {
  const events = new EventEmitter();
  events.setMaxListeners(0);

  async function cart(user: User, q: Query = db.q) {
    const rows = await q<{ dish_id: string; qty: number }>(
      "select dish_id, qty from cart_items where user_id = $1 order by dish_id", [user.id]);
    const items = rows.map(({ dish_id, qty }) => {
      const d = catalog.dishById.get(dish_id)!;
      return { dish_id, name: d.name, qty, price: d.price, line_total: d.price * qty, veg_type: d.veg_type };
    });
    const first = items.length ? catalog.restaurantById.get(catalog.dishById.get(items[0].dish_id)!.restaurant_id)! : null;
    const prep = Math.max(0, ...items.map((i) => catalog.dishById.get(i.dish_id)!.prep_minutes));
    const subtotal = items.reduce((s, i) => s + i.line_total, 0);
    const offer = first ? offerFor(first.id) : null;
    const discount = discountOn(offer, subtotal);
    const total = subtotal - discount;
    return {
      restaurant_id: first?.id ?? null, restaurant_name: first?.name ?? null, items, subtotal, discount, total,
      offer: offer?.label ?? null,
      eta_minutes: first ? etaMinutes(prep, distanceKm(first, user)) : null,
      over_budget: total > user.budget, budget: user.budget,
    };
  }

  function orderable(user: User, dishId: string) {
    const dish = catalog.dishById.get(dishId);
    if (!dish) throw new AppError("not_found", `No dish with id ${dishId}`, 404);
    const restaurant = catalog.restaurantById.get(dish.restaurant_id)!;
    const reason = dishViolation(dish, user);
    if (reason) throw new AppError("blocked_by_profile", `${dish.name} ${reason}, so it was not added.`, 422);
    if (restaurant.city !== user.city) throw new AppError("out_of_area", `${restaurant.name} does not deliver to ${user.city}`, 422);
    if (!isOpen(restaurant)) throw new AppError("restaurant_closed", `${restaurant.name} is closed and cannot take orders`, 422);
    return { dish, restaurant };
  }

  /** mode "add" increments, "set" replaces the quantity; quantity 0 with "set" removes the dish. */
  async function setItem(user: User, dishId: string, qty: number, mode: "add" | "set" = "add", replaceCart = false) {
    if (!Number.isInteger(qty) || qty < 0 || qty > 50 || (mode === "add" && qty === 0)) {
      throw new AppError("bad_quantity", "Quantity must be between 1 and 50");
    }
    if (qty === 0) {
      await db.q("delete from cart_items where user_id = $1 and dish_id = $2", [user.id, dishId]);
      return cart(user);
    }
    const { restaurant } = orderable(user, dishId);
    return db.tx(async (q) => {
      const current = await cart(user, q);
      if (current.restaurant_id && current.restaurant_id !== restaurant.id) {
        if (!replaceCart) {
          throw new AppError("different_restaurant",
            `Your cart has items from ${current.restaurant_name}. Set replace_cart to start a new cart from ${restaurant.name}.`, 409);
        }
        await q("delete from cart_items where user_id = $1", [user.id]);
      }
      const existing = current.items.find((i) => i.dish_id === dishId)?.qty ?? 0;
      const next = mode === "add" ? existing + qty : qty;
      if (next > 50) throw new AppError("bad_quantity", "You can order at most 50 of one dish");
      await q(`insert into cart_items values ($1,$2,$3) on conflict (user_id, dish_id) do update set qty = $3`,
        [user.id, dishId, next]);
      return cart(user, q);
    });
  }

  const cartHash = (user: User, c: Awaited<ReturnType<typeof cart>>) =>
    createHash("sha256").update(JSON.stringify([c.items.map((i) => [i.dish_id, i.qty, i.price]), user.address, user.city])).digest("hex");

  /** Re-checks every line: the profile or a restaurant may have changed since it was added. */
  function assertStillAllowed(user: User, c: Awaited<ReturnType<typeof cart>>) {
    if (!c.items.length) throw new AppError("empty_cart", "Your cart is empty", 422);
    for (const item of c.items) orderable(user, item.dish_id);
    if (!user.address.trim()) throw new AppError("no_address", "Add a delivery address to your profile first", 422);
  }

  async function preview(user: User) {
    const c = await cart(user);
    assertStillAllowed(user, c);
    const id = short("conf");
    const expires = new Date(Date.now() + config.confirmationTtlMs);
    await db.q("insert into confirmations values ($1,$2,$3,$4,$5,null)", [id, user.id, cartHash(user, c), c.total, expires]);
    const high = c.subtotal > config.highValue;
    const warnings = [];
    if (high) warnings.push(`This order is above ₹${config.highValue}. It needs a second, explicit confirmation.`);
    if (c.over_budget) warnings.push(`This order is above your usual budget of ₹${user.budget}.`);
    return { ...c, confirmation_id: id, expires_at: expires.toISOString(), address: user.address, requires_extra_confirmation: high, warnings };
  }

  /** The simulator is faster than real life, so the quoted minutes count down in step with it. */
  function timing(o: any) {
    const duration = config.orderStepMs * (STATUSES.length - 1);
    const deliversAt = new Date(o.created_at).getTime() + duration;
    const done = o.status === "DELIVERED" || o.status === "CANCELLED";
    const left = done ? 0 : Math.max(0, Math.min(1, (deliversAt - Date.now()) / duration));
    return { delivers_at: new Date(deliversAt).toISOString(), minutes_left: Math.ceil(o.eta_minutes * left), duration_seconds: duration / 1000 };
  }

  const view = (o: any) => ({
    ...timing(o), subtotal: o.total + o.discount, discount: o.discount as number,
    order_id: o.id, restaurant_id: o.restaurant_id, restaurant_name: catalog.restaurantById.get(o.restaurant_id)!.name,
    items: o.items, total: o.total, status: o.status as string, eta_minutes: o.eta_minutes, address: o.address,
    created_at: new Date(o.created_at).toISOString(),
  });

  /** The only way an order is created: a live, unused confirmation for exactly this cart. */
  async function place(user: User, confirmationId: string, confirmHighValue = false) {
    const order = await db.tx(async (q) => {
      const [conf] = await q(
        `update confirmations set used_at = now() where id = $1 and user_id = $2 and used_at is null and expires_at > now()
         returning cart_hash, total`, [confirmationId, user.id]);
      if (!conf) throw new AppError("invalid_confirmation", "That confirmation id is invalid, expired or already used. Call preview_order again.", 409);
      const c = await cart(user, q);
      assertStillAllowed(user, c);
      if (cartHash(user, c) !== conf.cart_hash) {
        throw new AppError("cart_changed", "The cart or address changed after the preview. Call preview_order again.", 409);
      }
      if (c.subtotal > config.highValue && !confirmHighValue) {
        throw new AppError("high_value_unconfirmed",
          `The order is ₹${c.subtotal}, above ₹${config.highValue}. Ask the user again, then retry with confirm_high_value: true.`, 409);
      }
      const [row] = await q(
        `insert into orders (id, user_id, restaurant_id, items, total, status, eta_minutes, address, discount)
         values ($1,$2,$3,$4::jsonb,$5,'PLACED',$6,$7,$8) returning *`,
        [short("ord"), user.id, c.restaurant_id, JSON.stringify(c.items), c.total, c.eta_minutes, user.address, c.discount]);
      await q("delete from cart_items where user_id = $1", [user.id]);
      return view(row);
    });
    events.emit(`user:${user.id}`, order);
    return order;
  }

  async function list(user: User) {
    return (await db.q("select * from orders where user_id = $1 order by created_at desc limit 50", [user.id])).map(view);
  }
  async function get(user: User, orderId?: string) {
    const [row] = orderId
      ? await db.q("select * from orders where id = $1 and user_id = $2", [orderId, user.id])
      : await db.q("select * from orders where user_id = $1 order by created_at desc limit 1", [user.id]);
    if (!row) throw new AppError("not_found", "Order not found", 404);
    return view(row);
  }
  async function cancel(user: User, orderId: string) {
    const [row] = await db.q(
      `update orders set status = 'CANCELLED' where id = $1 and user_id = $2 and status in ('PLACED','ACCEPTED') returning *`,
      [orderId, user.id]);
    if (row) {
      events.emit(`user:${user.id}`, view(row));
      return view(row);
    }
    const order = await get(user, orderId);
    throw new AppError("cannot_cancel", `An order that is ${order.status} can no longer be cancelled`, 409);
  }

  /** Demo control: moves one of your own orders on by one stage. */
  async function advance(user: User, orderId: string) {
    await get(user, orderId);
    await db.q("update orders set created_at = created_at - make_interval(secs => $2) where id = $1 and status not in ('DELIVERED','CANCELLED')",
      [orderId, config.orderStepMs / 1000]);
    await tick();
    return get(user, orderId);
  }

  /** Order-status simulator. Status follows elapsed time, so it survives restarts. */
  async function tick(now = Date.now()) {
    const open = await db.q("select * from orders where status not in ('DELIVERED','CANCELLED')");
    for (const o of open) {
      const step = Math.min(STATUSES.length - 1, Math.floor((now - new Date(o.created_at).getTime()) / config.orderStepMs));
      if (step <= STATUSES.indexOf(o.status)) continue;
      const [row] = await db.q("update orders set status = $2 where id = $1 and status = $3 returning *", [o.id, STATUSES[step], o.status]);
      if (row) events.emit(`user:${o.user_id}`, view(row));
    }
  }

  return { cart, setItem, preview, place, list, get, cancel, advance, tick, events };
}
export type Orders = ReturnType<typeof orderService>;
