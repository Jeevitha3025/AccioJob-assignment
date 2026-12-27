import { ArrowDown, ArrowUp, Check, ChevronRight, History, Loader2, Mic, Plug, ShoppingBag, SquarePen, Trash2, X } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { Link, useLocation } from "react-router-dom";
import type { Scenario } from "./Demo.tsx";
import { CartLines, PreviewCard } from "../cart.tsx";
import { api } from "../lib/api.ts";
import { useStore, type Message, type Step } from "../store.tsx";
import { cx, Drawer, ErrorState, rupees, Skeletons, Toggle, useLoad } from "../ui.tsx";

const LABELS: Record<string, string> = {
  search_restaurants: "Searching restaurants", get_menu: "Reading the menu", add_to_cart: "Updating your cart",
  view_cart: "Checking your cart", preview_order: "Preparing the preview", place_order: "Placing the order",
  track_order: "Tracking your order", cancel_order: "Cancelling the order",
};

// [sent to Genie, shown, speech code]
const LANGUAGES = [
  ["auto", "Auto", "en-IN"], ["English", "English", "en-IN"], ["Hindi", "हिन्दी", "hi-IN"], ["Tamil", "தமிழ்", "ta-IN"],
  ["Telugu", "తెలుగు", "te-IN"], ["Kannada", "ಕನ್ನಡ", "kn-IN"], ["Marathi", "मराठी", "mr-IN"], ["Bengali", "বাংলা", "bn-IN"],
];
const speechCode = () => LANGUAGES.find((l) => l[0] === localStorage.language)?.[2] ?? "en-IN";

function Trace({ steps }: { steps: Step[] }) {
  return (
    <details className="group mb-2 text-sm text-muted">
      <summary className="flex cursor-pointer list-none items-center gap-1">
        <ChevronRight className="size-4 transition-transform group-open:rotate-90" />{steps.length} tool {steps.length === 1 ? "call" : "calls"}
      </summary>
      <ol className="mt-2 space-y-2 border-l border-line pl-4">
        {steps.map((s) => (
          <li key={s.id}>
            <p className="flex items-center gap-2">
              {s.ok === undefined ? <Loader2 className="size-3.5 animate-spin" /> : s.ok ? <Check className="size-3.5 text-green-700" /> : <X className="size-3.5 text-red-700" />}
              <code className="text-ink">{s.name}</code><span>{s.summary}</span>
            </p>
            <code className="block pl-5.5 text-xs break-all">{JSON.stringify(s.args)}</code>
          </li>
        ))}
      </ol>
    </details>
  );
}

function Bubble({ m, active, onChange }: { m: Message; active: boolean; onChange: () => void }) {
  const { send, sending } = useStore();
  if (m.role === "user") return <div className="enter ml-auto max-w-[85%] rounded-xl bg-soft px-4 py-2 text-sm">{m.text}</div>;
  const running = m.steps.findLast((s) => s.ok === undefined);
  return (
    <div className="enter max-w-xl text-sm leading-6">
      {m.steps.length > 0 && <Trace steps={m.steps} />}
      {!m.text && sending && (
        <p className="flex items-center gap-2 text-muted"><Loader2 className="size-4 animate-spin" />{running ? `${LABELS[running.name]}…` : "Thinking…"}</p>
      )}
      <p className="whitespace-pre-wrap">{m.text}</p>
      {m.text.includes("Connect page") && (
        <Link to="/connect" className="mt-2 inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-surface px-3 font-medium hover:bg-soft">
          <Plug className="size-4 text-accent" />Open Connect page
        </Link>
      )}
      {m.preview && <PreviewCard preview={m.preview} active={active} busy={sending} onConfirm={() => send("yes")} onChange={onChange} />}
    </div>
  );
}

function ChatList({ current, open }: { current: string; open: (id?: string) => void }) {
  const { data, error, retry, setData } = useLoad(api.chats, []);
  const { toast } = useStore();
  if (error) return <ErrorState message={error} retry={retry} />;
  if (!data) return <div className="space-y-2"><Skeletons n={4} className="h-12" /></div>;
  if (!data.length) return <p className="py-8 text-center text-sm text-muted">No saved chats yet.</p>;
  return (
    <ul className="space-y-2">
      {data.map((c) => (
        <li key={c.id} className={cx("flex items-center rounded-lg border", c.id === current ? "border-accent" : "border-line")}>
          <button onClick={() => open(c.id)} className="min-w-0 flex-1 px-3 py-2 text-left">
            <span className="block truncate text-sm">{c.title}</span>
            <span className="text-xs text-muted">{new Date(c.updated_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })}</span>
          </button>
          <button aria-label={`Delete chat ${c.title}`} className="grid size-10 shrink-0 place-items-center text-muted"
            onClick={() => api.deleteChat(c.id).then(() => { setData(data.filter((x) => x.id !== c.id)); if (c.id === current) open(); }, (e) => toast(e.message))}>
            <Trash2 className="size-4" />
          </button>
        </li>
      ))}
    </ul>
  );
}

export default function Chat() {
  const { messages, send, sending, cart, profile, toast, conversation, openChat } = useStore();
  const [historyOpen, setHistoryOpen] = useState(false);
  const [language, setLanguage] = useState<string>(localStorage.language || "auto");
  const [draft, setDraft] = useState("");
  const [listening, setListening] = useState(false);
  const [speak, setSpeak] = useState(localStorage.speak === "1");
  const [cartOpen, setCartOpen] = useState(false);
  const [atBottom, setAtBottom] = useState(true);
  const scroller = useRef<HTMLDivElement>(null);
  const input = useRef<HTMLInputElement>(null);

  const toBottom = () => scroller.current?.scrollTo({ top: scroller.current.scrollHeight });
  useEffect(() => { if (atBottom) toBottom(); }, [messages]);
  const location = useLocation();
  const played = useRef("");
  useEffect(() => {
    // A demo scenario hands its steps over through router state; play them once.
    const scenario = location.state?.scenario as Scenario | undefined;
    if (!scenario || !messages || played.current === location.key) return;
    played.current = location.key;
    window.history.replaceState({ ...window.history.state, usr: null }, ""); // a reload must not replay it
    void play(scenario);
  }, [location.key, messages !== undefined]);
  async function play({ steps }: Scenario) {
    let previewed = false;
    for (const step of steps) {
      if (step === "yes" && !previewed) break;
      const reply = await send(step);
      previewed ||= !!reply?.preview;
      await new Promise((r) => setTimeout(r, 1800));
    }
  }

  const submit = (text: string) => {
    if (sending) return;
    setDraft("");
    setAtBottom(true);
    void send(text, (reply) => {
      if (speak && reply) {
        const voice = new SpeechSynthesisUtterance(reply.replaceAll("₹", "rupees "));
        voice.lang = speechCode();
        speechSynthesis.speak(voice);
      }
    });
  };

  const listen = () => {
    const Recognition = (window as any).SpeechRecognition ?? (window as any).webkitSpeechRecognition;
    if (!Recognition) return toast("Voice input is not supported in this browser");
    const r = new Recognition();
    r.lang = speechCode();
    r.onresult = (e: any) => setDraft(e.results[0][0].transcript);
    r.onerror = () => toast("I could not hear that");
    r.onend = () => setListening(false);
    setListening(true);
    r.start();
  };

  const meal = ((h) => (h < 11 ? "breakfast" : h < 16 ? "lunch" : h < 19 ? "snack" : "dinner"))(new Date().getHours());
  const suggestions = [`A spicy ${meal} under ₹300`, "Chicken biryani for two", "A dessert under ₹150", "Kuch halka khana chahiye", "Any offers today?", "My order is late", "How do I connect Claude?"]
    .filter((s) => profile?.diet === "nonveg" || !s.includes("Chicken"));
  const { data: past } = useLoad(api.orders, []);
  const counts = new Map<string, number>();
  for (const o of past ?? []) counts.set(o.restaurant_name, (counts.get(o.restaurant_name) ?? 0) + 1);
  const favourite = [...counts].sort((a, b) => b[1] - a[1])[0]?.[0];
  if (favourite) suggestions.unshift(`Your usual from ${favourite}`);
  const lastPreview = messages?.findLastIndex((m) => m.preview || m.order) ?? -1;

  return (
    <div className="flex h-[calc(100dvh-7.5rem)] md:h-dvh">
      <section className="relative flex min-w-0 flex-1 flex-col">
        <div className="flex items-center justify-between border-b border-line px-4 py-1">
          <Toggle label="Spoken replies" checked={speak} onChange={(v) => { setSpeak(v); localStorage.speak = v ? "1" : "0"; if (!v) speechSynthesis.cancel(); }} />
          <div className="ml-auto flex items-center gap-1 pr-2">
            <select aria-label="Language" value={language} className="h-9 w-24 rounded-lg border border-line bg-surface px-2 text-sm"
              onChange={(e) => { setLanguage(e.target.value); localStorage.language = e.target.value; }}>
              {LANGUAGES.map(([value, label]) => <option key={value} value={value}>{label}</option>)}
            </select>
            <button onClick={() => setHistoryOpen(true)} disabled={sending} className="flex h-10 items-center gap-2 rounded-lg px-2 text-sm hover:bg-soft disabled:opacity-50">
              <History className="size-4" /><span className="hidden sm:inline">Chats</span>
            </button>
            <button onClick={() => openChat()} disabled={sending} className="flex h-10 items-center gap-2 rounded-lg px-2 text-sm hover:bg-soft disabled:opacity-50">
              <SquarePen className="size-4" /><span className="hidden sm:inline">New chat</span>
            </button>
          </div>
          <button onClick={() => setCartOpen(true)} className="flex h-10 items-center gap-2 text-sm font-medium lg:hidden">
            <ShoppingBag className="size-4" />{rupees(cart?.total ?? 0)}
          </button>
        </div>

        <div ref={scroller} className="flex-1 overflow-y-auto px-4 py-6"
          onScroll={(e) => { const el = e.currentTarget; setAtBottom(el.scrollHeight - el.scrollTop - el.clientHeight < 80); }}>
          <div className="mx-auto max-w-2xl space-y-6">
            {!messages ? <Skeletons n={3} className="h-12" /> : !messages.length ? (
              <div className="pt-12">
                <h1 className="text-2xl font-semibold tracking-tight">What would you like to eat{profile?.name ? `, ${profile.name.split(" ")[0]}` : ""}?</h1>
                <p className="mt-2 text-sm text-muted">Genie respects your diet and allergens, and orders only after you say yes.</p>
                <div className="mt-6 flex flex-wrap gap-2">
                  {suggestions.map((s) => <button key={s} onClick={() => submit(s)} className="h-10 rounded-lg border border-line bg-surface px-3 text-sm hover:bg-soft">{s}</button>)}
                </div>
              </div>
            ) : messages.map((m, i) => (
              <Bubble key={i} m={m} active={i === lastPreview && !m.order} onChange={() => input.current?.focus()} />
            ))}
          </div>
        </div>

        {!atBottom && (
          <button aria-label="Scroll to latest" onClick={() => { setAtBottom(true); toBottom(); }}
            className="absolute right-4 bottom-20 grid size-10 place-items-center rounded-full border border-line bg-surface shadow-lg">
            <ArrowDown className="size-4" />
          </button>
        )}

        <form className="border-t border-line bg-surface p-3" onSubmit={(e) => { e.preventDefault(); submit(draft); }}>
          <div className="mx-auto flex max-w-2xl gap-2">
            <input ref={input} className="field" value={draft} maxLength={1000} onChange={(e) => setDraft(e.target.value)}
              placeholder={listening ? "Listening…" : "Order in English or Hinglish"} aria-label="Message Genie" />
            <button type="button" aria-label="Speak your order" aria-pressed={listening} onClick={listen}
              className={cx("grid size-10 shrink-0 place-items-center rounded-lg border", listening ? "border-accent text-accent" : "border-line")}>
              <Mic className="size-4" />
            </button>
            <button aria-label="Send" disabled={sending || !draft.trim()} className="grid size-10 shrink-0 place-items-center rounded-lg bg-accent text-white disabled:opacity-50">
              {sending ? <Loader2 className="size-4 animate-spin" /> : <ArrowUp className="size-4" />}
            </button>
          </div>
        </form>
      </section>

      <aside className="hidden w-80 shrink-0 overflow-y-auto border-l border-line bg-surface p-4 lg:block">
        <h2 className="mb-4 font-semibold">Cart</h2>
        <CartLines />
      </aside>
      <Drawer open={historyOpen} onClose={() => setHistoryOpen(false)} title="Your chats">
        {historyOpen && <ChatList current={conversation} open={(id) => { openChat(id); setHistoryOpen(false); }} />}
      </Drawer>
      <Drawer open={cartOpen} onClose={() => setCartOpen(false)} title="Your cart"><CartLines /></Drawer>
    </div>
  );
}
