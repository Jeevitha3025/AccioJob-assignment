import { Search, Star, Tag } from "lucide-react";
import { useEffect, useState } from "react";
import { Link } from "react-router-dom";
import { api } from "../lib/api.ts";
import { cx, Empty, ErrorState, Skeletons, Toggle, useLoad } from "../ui.tsx";

const CUISINES = ["Biryani", "Chinese", "Desserts", "Healthy", "North Indian", "Seafood", "South Indian", "Street Food"];

export default function Browse() {
  const [f, setF] = useState({ q: "", cuisine: "", maxPrice: "", minRating: "", maxEta: "", veg: false, openNow: false, discount: "" });
  const [query, setQuery] = useState(f);
  useEffect(() => { const t = setTimeout(() => setQuery(f), 300); return () => clearTimeout(t); }, [f]);
  const { data, error, loading, retry } = useLoad(
    () => api.restaurants(new URLSearchParams(Object.entries(query).filter(([, v]) => v).map(([k, v]) => [k, String(v)]))), [query]);

  const select = (key: keyof typeof f, label: string, options: [string, string][]) => (
    <select aria-label={label} className="field w-auto" value={f[key] as string} onChange={(e) => setF({ ...f, [key]: e.target.value })}>
      <option value="">{label}</option>
      {options.map(([v, text]) => <option key={v} value={v}>{text}</option>)}
    </select>
  );

  return (
    <main className="mx-auto max-w-5xl px-4 pt-6 pb-40">
      <h1 className="text-2xl font-semibold tracking-tight">Restaurants</h1>
      <div className="relative mt-4">
        <Search className="absolute top-3 left-3 size-4 text-muted" />
        <input className="field pl-9" placeholder="Search dishes or restaurants" value={f.q} onChange={(e) => setF({ ...f, q: e.target.value })} />
      </div>
      <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-2">
        {select("discount", "Any discount or none", [["any", "All offers"], ["20%", "20% off"], ["Flat", "Flat ₹50 off"], ["10%", "10% off"]])}
        {select("cuisine", "Any cuisine", CUISINES.map((c) => [c, c]))}
        {select("maxPrice", "Any price", [["150", "Under ₹150"], ["300", "Under ₹300"], ["500", "Under ₹500"]])}
        {select("minRating", "Any rating", [["3.5", "3.5 and above"], ["4", "4.0 and above"], ["4.5", "4.5 and above"]])}
        {select("maxEta", "Any delivery time", [["30", "Within 30 min"], ["45", "Within 45 min"], ["60", "Within 60 min"]])}
        <Toggle label="Veg only" checked={f.veg} onChange={(veg) => setF({ ...f, veg })} />
        <Toggle label="Open now" checked={f.openNow} onChange={(openNow) => setF({ ...f, openNow })} />
      </div>

      <div className={cx("mt-6 grid gap-3 sm:grid-cols-2 lg:grid-cols-3", loading && data && "opacity-60")}>
        {error ? <ErrorState message={error} retry={retry} />
          : !data ? <Skeletons />
          : !data.length ? <Empty title="No restaurants match">Try removing a filter.</Empty>
          : data.map((r) => (
            <Link key={r.restaurant_id} to={`/restaurants/${r.restaurant_id}`}
              className={cx("card block p-4 transition-colors hover:border-accent", !r.is_open && "opacity-50")}>
              <div className="flex items-start justify-between gap-2">
                <h2 className="font-semibold">{r.name}</h2>
                <span className="flex items-center gap-1 text-sm"><Star className="size-3.5 fill-current" />{r.rating}</span>
              </div>
              <p className="text-sm text-muted">{r.cuisine} · {"₹".repeat(r.price_band)}</p>
              <p className="mt-3 text-sm">{r.is_open ? `${r.eta_minutes} min · ${r.distance_km} km` : "Closed, not taking orders"}</p>
              {r.offer && <p className="mt-2 flex items-start gap-1.5 text-sm text-accent"><Tag className="mt-0.5 size-3.5 shrink-0" />{r.offer}</p>}
              <p className="mt-1 truncate text-sm text-muted">{r.matching_dishes?.map((d) => d.name).join(", ")}</p>
            </Link>
          ))}
      </div>
    </main>
  );
}
