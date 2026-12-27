// Every backend call lives here.
export interface Profile {
  name: string; email: string; address: string; city: string; diet: string; allergens: string[]; budget: number;
}
export interface MenuDish {
  dish_id: string; name: string; price: number; veg_type: "veg" | "egg" | "nonveg"; jain_friendly: boolean; spice_level: number;
  allergens: string[]; rating: number; prep_minutes: number; eta_minutes: number; allowed: boolean; blocked_reason: string | null;
}
export interface Restaurant {
  restaurant_id: string; name: string; cuisine: string; rating: number; is_open: boolean; distance_km: number;
  price_band: number; open_hours: string; description: string; offer: string | null; eta_minutes?: number; matching_dishes?: MenuDish[];
}
export interface Line { dish_id: string; name: string; qty: number; price: number; line_total: number; veg_type: MenuDish["veg_type"] }
export interface Cart {
  restaurant_id: string | null; restaurant_name: string | null; items: Line[]; total: number; eta_minutes: number | null;
  over_budget: boolean; budget: number; subtotal: number; discount: number; offer: string | null;
}
export interface Preview extends Cart {
  confirmation_id: string; expires_at: string; address: string; requires_extra_confirmation: boolean; warnings: string[];
}
export interface Order {
  order_id: string; restaurant_name: string; items: Line[]; total: number; status: string; eta_minutes: number;
  address: string; created_at: string; subtotal: number; discount: number; delivers_at: string; duration_seconds: number;
}

export interface Member { key: string; name: string; diet: string; allergens: string[] }
export interface Group {
  id: string; status: string; order_id: string | null; restaurant_name: string; host_name: string; is_host: boolean;
  dishes: { dish_id: string; name: string; price: number; veg_type: MenuDish["veg_type"]; allergens: string[] }[];
  items: (Line & { member: string; mine: boolean })[]; subtotal: number; discount: number; total: number; offer: string | null;
}

export class ApiError extends Error {
  constructor(public code: string, message: string, public status: number) { super(message); }
}

export const session = {
  get token() { return localStorage.getItem("token"); },
  set token(v: string | null) {
    if (v) localStorage.setItem("token", v);
    else { localStorage.removeItem("token"); localStorage.removeItem("conversation"); }
  },
};

async function raw(path: string, method = "GET", body?: unknown, signal?: AbortSignal) {
  const res = await fetch(`/api${path}`, {
    method, signal,
    headers: { "content-type": "application/json", ...(session.token ? { authorization: `Bearer ${session.token}` } : {}) },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (!res.ok) {
    const { error } = await res.json().catch(() => ({ error: null }));
    if (res.status === 401 && !path.startsWith("/auth")) { session.token = null; location.assign("/"); }
    throw new ApiError(error?.code ?? "network", error?.message ?? "Could not reach the server", res.status);
  }
  return res;
}
const json = <T>(path: string, method?: string, body?: unknown) => raw(path, method, body).then((r) => r.json() as Promise<T>);

/** Server-Sent Events over fetch, so the bearer token stays in a header. */
async function stream(res: Response, onEvent: (e: any) => void) {
  const reader = res.body!.pipeThrough(new TextDecoderStream()).getReader();
  let buffer = "";
  for (;;) {
    const { done, value } = await reader.read();
    if (done) return;
    buffer += value;
    const frames = buffer.split("\n\n");
    buffer = frames.pop()!;
    for (const f of frames) if (f.startsWith("data: ")) onEvent(JSON.parse(f.slice(6)));
  }
}

export const api = {
  signup: (body: object) => json<{ token: string }>("/auth/signup", "POST", body),
  login: (body: object) => json<{ token: string }>("/auth/login", "POST", body),
  profile: () => json<Profile>("/profile"),
  saveProfile: (p: Partial<Profile>) => json<Profile>("/profile", "PUT", p),
  restaurants: (params: URLSearchParams) => json<Restaurant[]>(`/restaurants?${params}`),
  menu: (id: string) => json<{ restaurant: Restaurant; dishes: MenuDish[] }>(`/restaurants/${id}/menu`),
  cart: () => json<Cart>("/cart"),
  addItem: (dishId: string, qty: number, replace = false) => json<Cart>("/cart/items", "POST", { dishId, qty, replace }),
  setItem: (dishId: string, qty: number) => json<Cart>(`/cart/items/${dishId}`, "PATCH", { qty }),
  preview: () => json<Preview>("/orders/preview", "POST"),
  placeOrder: (confirmationId: string, confirmHighValue: boolean) => json<Order>("/orders", "POST", { confirmationId, confirmHighValue }),
  orders: () => json<Order[]>("/orders"),
  order: (id: string) => json<Order>(`/orders/${id}`),
  cancel: (id: string) => json<Order>(`/orders/${id}/cancel`, "POST"),
  advance: (id: string) => json<Order>(`/orders/${id}/advance`, "POST"),
  demoToken: (profile: object) => json<{ token: string }>("/eval/token", "POST", profile),
  mcpToken: () => json<{ url: string; token: string }>("/mcp-token", "POST"),
  createGroup: (restaurantId: string) => json<{ id: string }>("/groups", "POST", { restaurantId }),
  group: (id: string, member?: Member) => json<Group>(`/groups/${id}/view`, "POST", { member }),
  groupItem: (id: string, member: Member, dishId: string, qty: number) => json<{ ok: true }>(`/groups/${id}/items`, "POST", { member, dishId, qty }),
  groupPreview: (id: string) =>
    json<{ confirmation_id: string; total: number; eta_minutes: number; requires_extra_confirmation: boolean }>(`/groups/${id}/preview`, "POST"),
  groupOrder: (id: string, confirmationId: string, confirmHighValue: boolean) =>
    json<{ order_id: string }>(`/groups/${id}/order`, "POST", { confirmationId, confirmHighValue }),
  chats: () => json<{ id: string; title: string; updated_at: string }[]>("/chats"),
  deleteChat: (id: string) => json<{ ok: true }>(`/chats/${id}`, "DELETE"),
  history: (id: string) => json<{ role: "user" | "assistant"; text: string }[]>(`/chat/${id}`),
  chat: async (conversationId: string, message: string, onEvent: (e: any) => void) =>
    stream(await raw("/chat", "POST", { conversationId, message, language: localStorage.language || "auto" }), onEvent),
  orderEvents: async (signal: AbortSignal, onEvent: (e: any) => void) =>
    stream(await raw("/orders/events", "GET", undefined, signal), onEvent),
};
