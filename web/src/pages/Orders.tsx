import { ArrowLeft, Check, FastForward } from "lucide-react";
import { useEffect, useState } from "react";
import { Link, useParams } from "react-router-dom";
import { Bill } from "../cart.tsx";
import { api, type Order } from "../lib/api.ts";
import { useStore } from "../store.tsx";
import { Button, cx, Empty, ErrorState, rupees, Skeletons, useLoad, VegMark } from "../ui.tsx";

const STAGES = ["PLACED", "ACCEPTED", "PREPARING", "OUT_FOR_DELIVERY", "DELIVERED"];
const label = (s: string) => s[0] + s.slice(1).toLowerCase().replaceAll("_", " ");

/** Minutes left, ticking like a delivery app. Seconds move at the simulator's speed. */
function Arrival({ order }: { order: Order }) {
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    const t = setInterval(() => setNow(Date.now()), 500);
    return () => clearInterval(t);
  }, []);
  const share = Math.max(0, Math.min(1, (new Date(order.delivers_at).getTime() - now) / (order.duration_seconds * 1000)));
  const seconds = Math.round(order.eta_minutes * 60 * share);
  return (
    <div className="card mt-4 p-4">
      <p className="text-sm text-muted">{seconds ? "Arriving in" : "Arriving any moment"}</p>
      <p className="text-3xl font-semibold tabular-nums">
        {Math.floor(seconds / 60)}<span className="text-base font-normal text-muted"> min </span>
        {String(seconds % 60).padStart(2, "0")}<span className="text-base font-normal text-muted"> sec</span>
      </p>
      <div className="mt-3 h-1.5 overflow-hidden rounded-full bg-soft" role="progressbar" aria-valuenow={Math.round((1 - share) * 100)}>
        <div className="h-full bg-accent transition-[width] duration-500" style={{ width: `${(1 - share) * 100}%` }} />
      </div>
      <p className="mt-2 text-xs text-muted">Demo speed: the simulator delivers in about {Math.round(order.duration_seconds)} seconds.</p>
    </div>
  );
}

export function OrderList() {
  const { data, error, retry } = useLoad(api.orders, []);
  return (
    <main className="mx-auto max-w-3xl px-4 pt-6 pb-32">
      <h1 className="text-2xl font-semibold tracking-tight">Orders</h1>
      <div className="mt-4 space-y-3">
        {error ? <ErrorState message={error} retry={retry} />
          : !data ? <Skeletons n={4} className="h-20" />
          : !data.length ? <Empty title="No orders yet"><Link to="/" className="text-accent">Ask Genie for something</Link></Empty>
          : data.map((o) => (
            <Link key={o.order_id} to={`/orders/${o.order_id}`} className="card flex items-center justify-between gap-4 p-4 hover:border-accent">
              <div>
                <p className="font-medium">{o.restaurant_name}</p>
                <p className="text-sm text-muted">{new Date(o.created_at).toLocaleString("en-IN", { dateStyle: "medium", timeStyle: "short" })} · {rupees(o.total)}</p>
              </div>
              <span className={cx("text-sm font-medium", o.status === "DELIVERED" ? "text-green-700" : o.status === "CANCELLED" ? "text-muted" : "text-accent")}>{label(o.status)}</span>
            </Link>
          ))}
      </div>
    </main>
  );
}

export function OrderDetail() {
  const { id = "" } = useParams();
  const { data: o, error, retry, setData } = useLoad(() => api.order(id), [id]);
  const { toast } = useStore();
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    const t = setInterval(() => api.order(id).then(setData, () => {}), 4000);
    return () => clearInterval(t);
  }, [id]);
  const stage = o ? STAGES.indexOf(o.status) : -1;

  return (
    <main className="mx-auto max-w-3xl px-4 pt-6 pb-32">
      <Link to="/orders" className="inline-flex items-center gap-1 text-sm text-muted"><ArrowLeft className="size-4" />Orders</Link>
      {error ? <ErrorState message={error} retry={retry} /> : !o ? <div className="mt-4"><Skeletons n={2} className="h-40" /></div> : (
        <>
          <h1 className="mt-3 text-2xl font-semibold tracking-tight">{o.restaurant_name}</h1>
          <p className="text-sm text-muted">{o.order_id}</p>
          {o.status !== "DELIVERED" && o.status !== "CANCELLED" && (
            <>
              <Arrival order={o} />
              <Button variant="secondary" className="mt-3" onClick={() => api.advance(o.order_id).then(setData, (e) => toast(e.message))}>
                <FastForward className="size-4" />Demo: skip to next stage
              </Button>
            </>
          )}
          <div className="card mt-4 p-4">
            {o.status === "CANCELLED" ? <p className="font-medium">This order was cancelled.</p> : (
              <ol>
                {STAGES.map((s, i) => (
                  <li key={s} className="flex gap-3">
                    <div className="flex flex-col items-center">
                      <span className={cx("grid size-6 place-items-center rounded-full border", i <= stage ? "border-green-700 bg-green-700 text-white" : "border-line")}>
                        {i <= stage && <Check className="size-3.5" />}
                      </span>
                      {i < STAGES.length - 1 && <span className={cx("h-6 w-px", i < stage ? "bg-green-700" : "bg-line")} />}
                    </div>
                    <span className={cx("text-sm", i === stage ? "font-semibold" : "text-muted")}>{label(s)}</span>
                  </li>
                ))}
              </ol>
            )}
          </div>
          <div className="card mt-3 p-4">
            <ul className="space-y-2 text-sm">
              {o.items.map((i) => <li key={i.dish_id} className="flex items-center gap-2"><VegMark type={i.veg_type} /><span className="flex-1">{i.qty} × {i.name}</span>{rupees(i.line_total)}</li>)}
            </ul>
            <Bill subtotal={o.subtotal} discount={o.discount} total={o.total} />
            <p className="mt-2 text-sm text-muted">Delivering to {o.address} · estimated {o.eta_minutes} min</p>
          </div>
          {(o.status === "PLACED" || o.status === "ACCEPTED") && (
            <Button variant="secondary" className="mt-4" busy={busy} onClick={async () => {
              setBusy(true);
              try { setData(await api.cancel(o.order_id)); toast("Order cancelled"); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
            }}>Cancel order</Button>
          )}
        </>
      )}
    </main>
  );
}
