import { ShieldCheck, ShoppingBag, Tag } from "lucide-react";
import { useEffect, useState } from "react";
import { useNavigate } from "react-router-dom";
import { api, type Preview } from "./lib/api.ts";
import { useStore } from "./store.tsx";
import { Button, rupees, Skeletons, Stepper, VegMark } from "./ui.tsx";

export function CartLines() {
  const { cart, changeQty, pendingDish } = useStore();
  if (!cart) return <div className="space-y-2"><Skeletons n={3} className="h-10" /></div>;
  if (!cart.items.length) return <p className="py-8 text-center text-sm text-muted">Your cart is empty.</p>;
  return (
    <>
      <p className="mb-2 text-sm font-medium">{cart.restaurant_name}</p>
      <ul className="divide-y divide-line">
        {cart.items.map((i) => (
          <li key={i.dish_id} className="flex items-center gap-2 py-3">
            <VegMark type={i.veg_type} />
            <div className="min-w-0 flex-1">
              <p className="truncate text-sm">{i.name}</p>
              <p className="text-sm text-muted">{rupees(i.line_total)}</p>
            </div>
            <Stepper qty={i.qty} busy={pendingDish === i.dish_id} onChange={(n) => changeQty(i.dish_id, n)} />
          </li>
        ))}
      </ul>
      <Bill subtotal={cart.subtotal} discount={cart.discount} total={cart.total} />
      {cart.offer && <p className="mt-2 flex items-center gap-2 text-sm text-accent"><Tag className="size-4 shrink-0" />{cart.discount ? `Offer applied: ${cart.offer}` : cart.offer}</p>}
      <p className="mt-1 text-sm text-muted">Arrives in about {cart.eta_minutes} min</p>
      {cart.over_budget && <p className="mt-2 text-sm text-red-700 dark:text-red-400">Above your usual budget of {rupees(cart.budget)}.</p>}
    </>
  );
}

export function Bill({ subtotal, discount, total }: { subtotal: number; discount: number; total: number }) {
  return (
    <div className="mt-3 border-t border-line pt-3">
      {discount > 0 && (
        <>
          <div className="flex justify-between text-sm text-muted"><span>Items</span><span>{rupees(subtotal)}</span></div>
          <div className="flex justify-between text-sm text-accent"><span>Offer discount</span><span>−{rupees(discount)}</span></div>
        </>
      )}
      <div className="flex justify-between font-semibold"><span>To pay</span><span>{rupees(total)}</span></div>
    </div>
  );
}

/** Order preview with expiry countdown. Totals above ₹2,000 need two clicks. */
export function PreviewCard({ preview, active, onConfirm, onChange, busy }:
  { preview: Preview; active: boolean; onConfirm: () => void; onChange: () => void; busy?: boolean }) {
  const left = useCountdown(preview.expires_at);
  const { profile } = useStore();
  return (
    <div className="card mt-3 p-4">
      <p className="text-sm font-semibold">Order preview · {preview.restaurant_name}</p>
      <ul className="mt-3 space-y-1 text-sm">
        {preview.items.map((i) => (
          <li key={i.dish_id} className="flex items-center gap-2">
            <VegMark type={i.veg_type} /><span className="flex-1">{i.qty} × {i.name}</span><span className="tabular-nums">{rupees(i.line_total)}</span>
          </li>
        ))}
      </ul>
      <Bill subtotal={preview.subtotal} discount={preview.discount} total={preview.total} />
      {profile && (
        <p className="mt-2 flex items-center gap-2 text-sm text-muted">
          <ShieldCheck className="size-4 shrink-0 text-accent" />
          Checked for you: {profile.diet === "nonveg" ? "any diet" : profile.diet}{profile.allergens.length ? `, no ${profile.allergens.join(", ").replace("_", " ")}` : ""}
        </p>
      )}
      <p className="mt-1 text-sm text-muted">About {preview.eta_minutes} min to {preview.address}</p>
      {preview.warnings.map((w) => <p key={w} className="mt-2 rounded-lg border border-red-700/40 px-3 py-2 text-sm text-red-700 dark:text-red-400">{w}</p>)}
      {active && (
        <div className="mt-4 flex flex-wrap items-center gap-2">
          <Button onClick={onConfirm} busy={busy} disabled={left <= 0}>Confirm order</Button>
          <Button variant="secondary" onClick={onChange}>Change something</Button>
          <span className="ml-auto text-xs tabular-nums text-muted">
            {left > 0 ? `Expires in ${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}` : "Preview expired"}
          </span>
        </div>
      )}
    </div>
  );
}

function useCountdown(until: string) {
  const remaining = () => Math.max(0, Math.round((new Date(until).getTime() - Date.now()) / 1000));
  const [left, setLeft] = useState(remaining);
  useEffect(() => {
    const t = setInterval(() => setLeft(remaining()), 1000);
    return () => clearInterval(t);
  }, [until]);
  return left;
}

/** Manual checkout for people browsing without Genie. */
export function Checkout({ done }: { done: () => void }) {
  const { cart, setCart, toast } = useStore();
  const [preview, setPreview] = useState<Preview>();
  const [busy, setBusy] = useState(false);
  const [askedTwice, setAskedTwice] = useState(false);
  const navigate = useNavigate();
  useEffect(() => { setPreview(undefined); setAskedTwice(false); }, [cart]);

  const run = async (fn: () => Promise<void>) => {
    setBusy(true);
    try { await fn(); } catch (e) { toast((e as Error).message); } finally { setBusy(false); }
  };
  const place = () => run(async () => {
    if (preview!.requires_extra_confirmation && !askedTwice) {
      setAskedTwice(true);
      toast(`${rupees(preview!.total)} is a large order. Press confirm once more.`);
      return;
    }
    const order = await api.placeOrder(preview!.confirmation_id, preview!.requires_extra_confirmation);
    setCart(await api.cart());
    done();
    navigate(`/orders/${order.order_id}`);
  });

  return (
    <>
      <CartLines />
      {preview ? <PreviewCard preview={preview} active busy={busy} onConfirm={place} onChange={() => setPreview(undefined)} />
        : !!cart?.items.length && (
          <Button className="mt-4 w-full" busy={busy} onClick={() => run(async () => setPreview(await api.preview()))}>
            <ShoppingBag className="size-4" />Review order
          </Button>)}
    </>
  );
}
