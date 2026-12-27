import { Bot, ClipboardList, LogOut, Moon, Plug, ShoppingBag, Sun, User, UtensilsCrossed, MessageSquare, PlayCircle } from "lucide-react";
import { StrictMode, useState } from "react";
import { createRoot } from "react-dom/client";
import { BrowserRouter, Link, NavLink, Route, Routes, useLocation } from "react-router-dom";
import { Checkout } from "./cart.tsx";
import { session } from "./lib/api.ts";
import Auth from "./pages/Auth.tsx";
import Browse from "./pages/Browse.tsx";
import Chat from "./pages/Chat.tsx";
import Connect from "./pages/Connect.tsx";
import GroupPage from "./pages/Group.tsx";
import Demo from "./pages/Demo.tsx";
import Menu from "./pages/Menu.tsx";
import { OrderDetail, OrderList } from "./pages/Orders.tsx";
import ProfilePage from "./pages/Profile.tsx";
import { StoreProvider, useStore } from "./store.tsx";
import { cx, Drawer, rupees } from "./ui.tsx";
import "./styles.css";

const NAV = [
  ["/", "Genie", MessageSquare], ["/browse", "Browse", UtensilsCrossed], ["/orders", "Orders", ClipboardList],
  ["/profile", "Profile", User], ["/connect", "Connect", Plug], ["/demo", "Demo", PlayCircle],
] as const;

function ThemeButton() {
  const [dark, setDark] = useState(document.documentElement.classList.contains("dark"));
  const Icon = dark ? Sun : Moon;
  return (
    <button aria-label="Toggle dark mode" className="grid size-10 place-items-center rounded-lg text-muted hover:bg-soft"
      onClick={() => { document.documentElement.classList.toggle("dark", !dark); localStorage.theme = dark ? "light" : "dark"; setDark(!dark); }}>
      <Icon className="size-4" />
    </button>
  );
}
const logout = () => { session.token = null; location.assign("/"); };

function Shell() {
  const { pathname } = useLocation();
  const { cart } = useStore();
  const [open, setOpen] = useState(false);
  const browsing = pathname.startsWith("/browse") || pathname.startsWith("/restaurants");
  const count = cart?.items.reduce((s, i) => s + i.qty, 0) ?? 0;
  return (
    <div className="md:flex">
      <aside className="sticky top-0 hidden h-dvh w-56 shrink-0 flex-col border-r border-line bg-surface p-4 md:flex">
        <Link to="/" className="mb-6 px-3 text-lg font-bold tracking-tight">Twiggy <span className="text-accent">Genie</span></Link>
        <nav className="space-y-1">
          {NAV.map(([to, label, Icon]) => (
            <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) =>
              cx("flex h-10 items-center gap-3 rounded-lg px-3 text-sm", isActive ? "bg-soft font-medium text-accent" : "text-muted hover:bg-soft")}>
              <Icon className="size-4" />{label}
            </NavLink>
          ))}
        </nav>
        <div className="mt-auto flex justify-between">
          <ThemeButton />
          <button aria-label="Log out" onClick={logout} className="grid size-10 place-items-center rounded-lg text-muted hover:bg-soft"><LogOut className="size-4" /></button>
        </div>
      </aside>

      <div className="min-w-0 flex-1">
        <header className="flex h-14 items-center justify-between border-b border-line bg-surface px-4 md:hidden">
          <Link to="/" className="font-bold">Twiggy <span className="text-accent">Genie</span></Link>
          <div className="flex"><ThemeButton /><button aria-label="Log out" onClick={logout} className="grid size-10 place-items-center text-muted"><LogOut className="size-4" /></button></div>
        </header>
        <Routes>
          <Route path="/" element={<Chat />} />
          <Route path="/browse" element={<Browse />} />
          <Route path="/restaurants/:id" element={<Menu />} />
          <Route path="/orders" element={<OrderList />} />
          <Route path="/orders/:id" element={<OrderDetail />} />
          <Route path="/profile" element={<ProfilePage />} />
          <Route path="/connect" element={<Connect />} />
          <Route path="/demo" element={<Demo />} />
          <Route path="*" element={<Chat />} />
        </Routes>
      </div>

      {pathname !== "/" && (
        <div className="fixed right-4 bottom-20 z-30 flex flex-col items-end gap-2 md:bottom-6">
          {browsing && count > 0 && (
            <button onClick={() => setOpen(true)} className="enter flex h-12 items-center gap-2 rounded-xl bg-accent px-4 text-sm font-semibold text-white shadow-lg">
              <ShoppingBag className="size-4" />{count} {count === 1 ? "item" : "items"} · {rupees(cart!.total)}
            </button>
          )}
          <Link to="/" className="flex h-12 items-center gap-2 rounded-xl border border-line bg-surface px-4 text-sm font-medium shadow-lg">
            <Bot className="size-4 text-accent" />Ask Genie
          </Link>
        </div>
      )}
      <Drawer open={open} onClose={() => setOpen(false)} title="Your cart"><Checkout done={() => setOpen(false)} /></Drawer>

      <nav className="fixed inset-x-0 bottom-0 z-30 grid h-16 grid-cols-6 border-t border-line bg-surface md:hidden">
        {NAV.map(([to, label, Icon]) => (
          <NavLink key={to} to={to} end={to === "/"} className={({ isActive }) =>
            cx("flex flex-col items-center justify-center gap-1 text-xs", isActive ? "text-accent" : "text-muted")}>
            <Icon className="size-5" />{label}
          </NavLink>
        ))}
      </nav>
    </div>
  );
}

createRoot(document.getElementById("root")!).render(
  <StrictMode>
    <BrowserRouter>
      {/* A shared group link works without an account. */}
      {location.pathname.startsWith("/group/") ? <GroupPage id={location.pathname.split("/")[2]} />
        : session.token ? <StoreProvider><Shell /></StoreProvider> : <Auth />}
    </BrowserRouter>
  </StrictMode>,
);
