// Offers are our own addition (the dataset has none). They are fixed per restaurant, so results are reproducible.
export interface Offer { label: string; min: number; percent?: number; flat?: number; cap?: number }

const OFFERS: Offer[] = [
  { label: "20% off up to ₹100 on orders above ₹299", min: 299, percent: 20, cap: 100 },
  { label: "Flat ₹50 off on orders above ₹249", min: 249, flat: 50 },
  { label: "10% off up to ₹75 on orders above ₹199", min: 199, percent: 10, cap: 75 },
];

/** Every other restaurant runs one of the offers. */
export function offerFor(restaurantId: string): Offer | null {
  const n = Number(restaurantId.slice(1));
  return n % 2 ? OFFERS[((n - 1) / 2) % OFFERS.length] : null;
}

export function discountOn(offer: Offer | null, subtotal: number): number {
  if (!offer || subtotal < offer.min) return 0;
  return offer.flat ?? Math.min(offer.cap!, Math.floor((subtotal * offer.percent!) / 100));
}
