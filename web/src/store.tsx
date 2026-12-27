import { createContext, useCallback, useContext, useEffect, useRef, useState, type ReactNode } from "react";
import { Celebrate } from "./celebrate.tsx";
import { api, ApiError, type Cart, type Order, type Preview, type Profile } from "./lib/api.ts";

export interface Step { id: string; name: string; args: object; ok?: boolean; summary?: string }
export interface Message { role: "user" | "assistant"; text: string; steps: Step[]; preview?: Preview; order?: Order }

function useStoreValue() {
  const [profile, setProfile] = useState<Profile>();
  const [cart, setCart] = useState<Cart>();
  // Messages are kept per chat, so switching back keeps previews and tool traces.
  const [chats, setChats] = useState<Record<string, Message[]>>({});
  const [sending, setSending] = useState(false);
  const [toasts, setToasts] = useState<{ id: number; text: string }[]>([]);
  const [pendingDish, setPendingDish] = useState<string>();
  const [conversation, setConversation] = useState<string>(() => (localStorage.conversation ??= crypto.randomUUID()));
  const current_ = useRef(conversation);
  current_.current = conversation;
  const messages = chats[conversation];
  const setMessagesOf = useCallback((id: string, update: (m: Message[] | undefined) => Message[]) =>
    setChats((all) => ({ ...all, [id]: update(all[id]) })), []);
  const openChat = useCallback((id?: string) => {
    const next = id ?? crypto.randomUUID();
    localStorage.conversation = next;
    setConversation(next);
  }, []);
  const nextToast = useRef(0);

  const toast = useCallback((text: string) => {
    const id = ++nextToast.current;
    setToasts((t) => [...t.slice(-2), { id, text }]);
    setTimeout(() => setToasts((t) => t.filter((x) => x.id !== id)), 3500);
  }, []);

  useEffect(() => {
    api.profile().then(setProfile, (e) => toast(e.message));
    api.cart().then(setCart, (e) => toast(e.message));
  }, [toast]);
  useEffect(() => {
    if (messages) return;
    const load = (list: Message[]) => setMessagesOf(conversation, (now) => now ?? list);
    api.history(conversation).then((h) => load(h.map((m) => ({ ...m, steps: [] }))), () => load([]));
  }, [conversation, messages === undefined]);

  // Live order tracking, pushed into the chat.
  useEffect(() => {
    const abort = new AbortController();
    const listen = async () => {
      while (!abort.signal.aborted) {
        await api.orderEvents(abort.signal, ({ order }: { order: Order }) => {
          if (order.status === "PLACED") return;
          const text = `Order from ${order.restaurant_name}: ${order.status.replaceAll("_", " ").toLowerCase()}.`;
          toast(text);
          setMessagesOf(current_.current, (m) => [...(m ?? []), { role: "assistant", text, steps: [] }]);
        }).catch(() => {});
        await new Promise((r) => setTimeout(r, 3000));
      }
    };
    void listen();
    return () => abort.abort();
  }, [toast]);

  const changeQty = useCallback(async (dishId: string, qty: number) => {
    setPendingDish(dishId);
    try {
      const inCart = cart?.items.some((i) => i.dish_id === dishId);
      try {
        setCart(await (inCart ? api.setItem(dishId, qty) : api.addItem(dishId, qty)));
      } catch (e) {
        if (!(e instanceof ApiError && e.code === "different_restaurant" && confirm(`Start a new cart? It has items from ${cart?.restaurant_name}.`))) throw e;
        setCart(await api.addItem(dishId, qty, true));
      }
      toast(qty === 0 ? "Removed from cart" : inCart ? "Cart updated" : "Added to cart");
    } catch (e) {
      toast((e as Error).message);
    } finally {
      setPendingDish(undefined);
    }
  }, [cart, toast]);

  const send = useCallback(async (text: string, onReply?: (reply: string) => void) => {
    if (!text.trim()) return;
    setSending(true);
    const reply: Message = { role: "assistant", text: "", steps: [] };
    const chat = current_.current; // replies stay in the chat they were asked in
    setMessagesOf(chat, (m) => [...(m ?? []), { role: "user", text, steps: [] }, reply]);
    let current = reply;
    const update = (patch: Partial<Message>) => {
      const previous = current;
      const next = { ...current, ...patch };
      current = next;
      setMessagesOf(chat, (m) => (m ?? []).map((x) => (x === previous ? next : x)));
    };
    try {
      await api.chat(chat, text, (e) => {
        if (e.type === "token") update({ text: current.text + e.text });
        if (e.type === "tool_call") update({ steps: [...current.steps, { id: e.id, name: e.name, args: e.args }] });
        if (e.type === "tool_result") update({ steps: current.steps.map((s) => (s.id === e.id ? { ...s, ok: e.ok, summary: e.summary } : s)) });
        if (e.type === "cart") setCart(e.cart);
        if (e.type === "preview") update({ preview: e.preview });
        if (e.type === "order") { update({ order: e.order }); toast("Order placed"); }
        if (e.type === "error") update({ text: e.message });
      });
      onReply?.(current.text);
    } catch (e) {
      update({ text: (e as Error).message });
    } finally {
      setSending(false);
    }
    return current;
  }, [toast, setMessagesOf]);

  return { profile, setProfile, cart, setCart, messages, send, sending, conversation, openChat, changeQty, pendingDish, toast, toasts };
}

const Store = createContext<ReturnType<typeof useStoreValue>>(null!);
export const useStore = () => useContext(Store);
export function StoreProvider({ children }: { children: ReactNode }) {
  const value = useStoreValue();
  return (
    <Store.Provider value={value}>
      {children}
      <Celebrate discount={value.cart?.discount} />
      <div aria-live="polite" className="pointer-events-none fixed inset-x-0 top-4 z-50 flex flex-col items-center gap-2 px-4">
        {value.toasts.map((t) => <div key={t.id} className="enter rounded-lg bg-ink px-4 py-2 text-sm text-bg">{t.text}</div>)}
      </div>
    </Store.Provider>
  );
}
