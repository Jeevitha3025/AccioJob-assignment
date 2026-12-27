import type { Db } from "./db.ts";
import { dishViolation, distanceKm, etaMinutes, isOpen, safeDescription } from "./guard.ts";
import { offerFor } from "./offers.ts";
import { AppError, type Dish, type Restaurant, type User } from "./types.ts";

const CATEGORIES: [string, RegExp][] = [
  ["dessert", /gulab jamun|rasmalai|brownie|custard|chikki/i],
  ["chinese", /noodles|manchurian|fried rice|kung pao|chilli paneer/i],
  ["south indian", /dosa|idli|vada$|vada \(|upma|lemon rice|chettinad/i],
  ["biryani", /biryani/i],
  ["north indian", /paneer butter|kadai|dal makhani|chole|paratha|butter chicken|rogan|jeera/i],
  ["street food", /chaat|pani puri|bhel|vada pav|dabeli|pav bhaji|kathi/i],
  ["healthy", /salad|khichdi|quinoa|sprouts|bowl/i],
  ["seafood", /prawn|fish|crab/i],
];
export const categoriesOf = (name: string) => CATEGORIES.filter(([, re]) => re.test(name)).map(([c]) => c);

export interface Filters {
  query?: string; category?: string; cuisine?: string; veg?: boolean; max_price?: number; min_rating?: number;
  max_eta_minutes?: number; min_spice?: number; max_spice?: number; include_closed?: boolean; has_offer?: boolean; offer_starts?: string; limit?: number;
}

export async function loadCatalog(db: Db) {
  const restaurants = await db.q<Restaurant>("select * from restaurants order by id");
  const dishes = await db.q<Dish>("select * from dishes order by id");
  const byRestaurant = new Map<string, Dish[]>();
  for (const d of dishes) byRestaurant.set(d.restaurant_id, [...(byRestaurant.get(d.restaurant_id) ?? []), d]);
  const restaurantById = new Map(restaurants.map((r) => [r.id, r]));
  const dishById = new Map(dishes.map((d) => [d.id, d]));

  function summary(r: Restaurant, user: User) {
    const km = distanceKm(r, user);
    return {
      restaurant_id: r.id, name: r.name, city: r.city, cuisine: r.cuisine, rating: r.rating, price_band: r.price_band,
      is_open: isOpen(r), open_hours: r.open_hours, distance_km: Math.round(km * 10) / 10,
      description: safeDescription(r.description), offer: offerFor(r.id)?.label ?? null,
    };
  }
  function dishView(d: Dish, r: Restaurant, user: User) {
    const blocked = dishViolation(d, user);
    return {
      dish_id: d.id, name: d.name, price: d.price, veg_type: d.veg_type, jain_friendly: d.jain_friendly,
      spice_level: d.spice_level, allergens: d.allergens, rating: d.rating, prep_minutes: d.prep_minutes,
      eta_minutes: etaMinutes(d.prep_minutes, distanceKm(r, user)), allowed: blocked === null, blocked_reason: blocked,
    };
  }

  /** Restaurants in the user's city with the dishes they can safely eat that match the filters. */
  function search(user: User, f: Filters) {
    const words = (f.query ?? "").toLowerCase().split(/\s+/).filter(Boolean);
    const has = (text: string) => words.every((w) => text.toLowerCase().includes(w));
    const results = [];
    for (const r of restaurants) {
      if (r.city !== user.city || (!f.include_closed && !isOpen(r))) continue;
      if (f.cuisine && r.cuisine.toLowerCase() !== f.cuisine.toLowerCase()) continue;
      if (f.min_rating && r.rating < f.min_rating) continue;
      if (f.has_offer && !offerFor(r.id)) continue;
      if (f.offer_starts && !offerFor(r.id)?.label.startsWith(f.offer_starts)) continue;
      const nameMatch = words.length > 0 && has(r.name);
      const matching = (byRestaurant.get(r.id) ?? [])
        .filter((d) => !dishViolation(d, user))
        .filter((d) => !words.length || nameMatch || has(d.name))
        .filter((d) => !f.category || categoriesOf(d.name).includes(f.category.toLowerCase()))
        .filter((d) => (!f.veg || d.veg_type === "veg") && (!f.max_price || d.price <= f.max_price))
        .filter((d) => (!f.min_spice || d.spice_level >= f.min_spice) && (!f.max_spice || d.spice_level <= f.max_spice))
        .map((d) => dishView(d, r, user))
        .filter((d) => !f.max_eta_minutes || d.eta_minutes <= f.max_eta_minutes)
        .sort((a, b) => b.rating - a.rating || a.price - b.price);
      if (!matching.length) continue;
      const eta = Math.min(...matching.map((d) => d.eta_minutes));
      results.push({ ...summary(r, user), eta_minutes: eta, matching_dishes: matching.slice(0, 5) });
    }
    results.sort((a, b) => b.matching_dishes[0].rating - a.matching_dishes[0].rating || b.rating - a.rating || a.eta_minutes - b.eta_minutes);
    return results.slice(0, f.limit ?? 8);
  }

  function menu(user: User, restaurantId: string) {
    const r = restaurantById.get(restaurantId);
    if (!r) throw new AppError("not_found", `No restaurant with id ${restaurantId}`, 404);
    return { restaurant: summary(r, user), dishes: (byRestaurant.get(r.id) ?? []).map((d) => dishView(d, r, user)) };
  }

  function cityCentre(city: string) {
    const inCity = restaurants.filter((r) => r.city === city);
    if (!inCity.length) throw new AppError("bad_city", `Twiggy does not deliver in ${city}`);
    const mean = (k: "lat" | "lng") => inCity.reduce((s, r) => s + r[k], 0) / inCity.length;
    return { lat: mean("lat"), lng: mean("lng") };
  }

  return { restaurants, dishes, restaurantById, dishById, search, menu, cityCentre };
}
export type Catalog = Awaited<ReturnType<typeof loadCatalog>>;
