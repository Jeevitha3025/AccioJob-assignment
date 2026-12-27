import { ArrowLeft, Flame, Tag, Users } from "lucide-react";
import { useState } from "react";
import { Link, useParams } from "react-router-dom";
import { api } from "../lib/api.ts";
import { useStore } from "../store.tsx";
import { Button, cx, ErrorState, rupees, Skeletons, Stepper, Toggle, useLoad, VegMark } from "../ui.tsx";

export default function Menu() {
  const { id = "" } = useParams();
  const { data, error, retry } = useLoad(() => api.menu(id), [id]);
  const { cart, changeQty, pendingDish, toast } = useStore();
  const [safeOnly, setSafeOnly] = useState(true);
  const r = data?.restaurant;

  return (
    <main className="mx-auto max-w-3xl px-4 pt-6 pb-40">
      <Link to="/browse" className="inline-flex items-center gap-1 text-sm text-muted"><ArrowLeft className="size-4" />Restaurants</Link>
      {r && (
        <header className="mt-3">
          <h1 className="text-2xl font-semibold tracking-tight">{r.name}</h1>
          <p className="mt-1 text-sm text-muted">{r.cuisine} · {r.rating} rating · {r.distance_km} km · {r.open_hours}</p>
          <p className="mt-1 text-sm text-muted">{r.description}</p>
          {r.offer && <p className="card mt-3 flex items-center gap-2 p-3 text-sm text-accent"><Tag className="size-4 shrink-0" />{r.offer}</p>}
          {!r.is_open && <p className="card mt-3 p-3 text-sm">This restaurant is closed and cannot take orders.</p>}
          {r.is_open && (
            <Button variant="secondary" className="mt-3 mr-4"
              onClick={() => api.createGroup(r.restaurant_id).then((g) => location.assign(`/group/${g.id}`), (e) => toast(e.message))}>
              <Users className="size-4" />Start a group order
            </Button>
          )}
          <Toggle label="Only dishes safe for me" checked={safeOnly} onChange={setSafeOnly} />
        </header>
      )}
      <ul className="mt-4 space-y-3">
        {error ? <ErrorState message={error} retry={retry} />
          : !data ? <Skeletons className="h-24" />
          : data.dishes.filter((d) => !safeOnly || d.allowed).map((d) => {
            const qty = cart?.items.find((i) => i.dish_id === d.dish_id)?.qty;
            return (
              <li key={d.dish_id} className={cx("card flex items-center gap-4 p-4", !d.allowed && "opacity-60")}>
                <div className="min-w-0 flex-1">
                  <p className="flex items-center gap-2 font-medium"><VegMark type={d.veg_type} />{d.name}</p>
                  <p className="mt-1 text-sm">{rupees(d.price)} <span className="text-muted">· {d.eta_minutes} min · {d.rating} rating</span></p>
                  <p className="mt-1 flex flex-wrap items-center gap-2 text-xs text-muted">
                    <span className="flex items-center gap-0.5" title={`Spice level ${d.spice_level} of 5`}>
                      <Flame className="size-3" />{d.spice_level}/5
                    </span>
                    {d.jain_friendly && <span className="rounded border border-line px-1.5">Jain</span>}
                    {d.allergens.length > 0 && <span>Contains {d.allergens.join(", ").replace("_", " ")}</span>}
                  </p>
                  {!d.allowed && <p className="mt-1 text-xs text-red-700 dark:text-red-400">Not for you: it {d.blocked_reason}.</p>}
                </div>
                {qty ? <Stepper qty={qty} busy={pendingDish === d.dish_id} onChange={(n) => changeQty(d.dish_id, n)} />
                  : <Button variant="secondary" busy={pendingDish === d.dish_id} disabled={!d.allowed || !r?.is_open} onClick={() => changeQty(d.dish_id, 1)}>Add</Button>}
              </li>
            );
          })}
      </ul>
    </main>
  );
}
