import { Copy, Users } from "lucide-react";
import { useCallback, useEffect, useState, type FormEvent } from "react";
import { api, type Group, type Member } from "../lib/api.ts";
import { Bill } from "../cart.tsx";
import { Button, cx, Empty, rupees, Segmented, Skeletons, Stepper, VegMark } from "../ui.tsx";
import { DIETS } from "./Profile.tsx";

const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"];
const newKey = () => (localStorage.groupKey ??= crypto.randomUUID());
const saved = (): Member | undefined => (localStorage.groupMember ? JSON.parse(localStorage.groupMember) : undefined);

function Join({ onJoin }: { onJoin: (m: Member) => void }) {
  const [f, setF] = useState({ name: "", diet: "veg", allergens: [] as string[] });
  const submit = (e: FormEvent) => {
    e.preventDefault();
    onJoin({ key: newKey(), ...f });
  };
  return (
    <form onSubmit={submit} className="card mt-4 space-y-4 p-4">
      <p className="text-sm font-medium">Tell us about you, so we only show dishes you can eat.</p>
      <label className="block text-sm">Your name<input className="field mt-1" required maxLength={30} value={f.name} onChange={(e) => setF({ ...f, name: e.target.value })} /></label>
      <Segmented options={DIETS} value={f.diet} onChange={(diet) => setF({ ...f, diet })} />
      <div className="flex flex-wrap gap-2">
        {ALLERGENS.map((a) => (
          <label key={a} className={cx("flex h-9 items-center gap-2 rounded-lg border px-3 text-sm capitalize", f.allergens.includes(a) ? "border-accent" : "border-line")}>
            <input type="checkbox" className="accent-accent" checked={f.allergens.includes(a)}
              onChange={() => setF({ ...f, allergens: f.allergens.includes(a) ? f.allergens.filter((x) => x !== a) : [...f.allergens, a] })} />
            {a.replace("_", " ")}
          </label>
        ))}
      </div>
      <Button className="w-full">Join the order</Button>
    </form>
  );
}

export default function GroupPage({ id }: { id: string }) {
  const [member, setMember] = useState(saved);
  const [group, setGroup] = useState<Group>();
  const [note, setNote] = useState("");
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<Awaited<ReturnType<typeof api.groupPreview>>>();
  const [askedTwice, setAskedTwice] = useState(false);

  const refresh = useCallback(() => api.group(id, member).then(setGroup, (e) => setNote(e.message)), [id, member]);
  useEffect(() => {
    void refresh();
    const t = setInterval(refresh, 4000);
    return () => clearInterval(t);
  }, [refresh]);
  const act = async (fn: () => Promise<unknown>) => {
    setBusy(true);
    setNote("");
    try { await fn(); await refresh(); } catch (e) { setNote((e as Error).message); setPreview(undefined); } finally { setBusy(false); }
  };

  if (!group) return <main className="mx-auto max-w-2xl p-4">{note ? <Empty title={note} /> : <Skeletons n={4} className="mb-3 h-16" />}</main>;
  const open = group.status === "open";
  const mine = (dishId: string) => group.items.find((i) => i.mine && i.dish_id === dishId)?.qty ?? 0;
  const confirmOrder = () => act(async () => {
    if (preview!.requires_extra_confirmation && !askedTwice) {
      setAskedTwice(true);
      setNote(`${rupees(preview!.total)} is a large order. Press confirm once more.`);
      return;
    }
    const { order_id } = await api.groupOrder(id, preview!.confirmation_id, preview!.requires_extra_confirmation);
    location.assign(`/orders/${order_id}`);
  });

  return (
    <main className="mx-auto max-w-2xl px-4 pt-6 pb-24">
      <p className="flex items-center gap-2 text-sm text-accent"><Users className="size-4" />Group order hosted by {group.is_host ? "you" : group.host_name}</p>
      <h1 className="mt-1 text-2xl font-semibold tracking-tight">{group.restaurant_name}</h1>
      {group.offer && <p className="mt-1 text-sm text-muted">{group.offer}</p>}
      {group.is_host && open && (
        <div className="card mt-4 p-4">
          <p className="text-sm font-medium">Send this link to your friends</p>
          <div className="mt-2 flex gap-2">
            <pre className="field overflow-x-auto text-xs leading-6">{location.href}</pre>
            <button aria-label="Copy link" className="grid size-10 shrink-0 place-items-center rounded-lg border border-line"
              onClick={() => navigator.clipboard.writeText(location.href).then(() => setNote("Link copied"), () => setNote("Copy failed"))}>
              <Copy className="size-4" />
            </button>
          </div>
        </div>
      )}
      {note && <p role="status" className="card mt-3 p-3 text-sm">{note}</p>}
      {!open && <Empty title="This order has been placed">{group.order_id && <a className="text-accent" href={`/orders/${group.order_id}`}>Track it</a>}</Empty>}

      <section className="card mt-4 p-4">
        <h2 className="font-semibold">The order so far</h2>
        {!group.items.length && <p className="mt-2 text-sm text-muted">Nothing yet.</p>}
        <ul className="mt-2 space-y-2 text-sm">
          {group.items.map((i, n) => (
            <li key={n} className="flex items-center gap-2">
              <VegMark type={i.veg_type} /><span className="flex-1">{i.qty} × {i.name} <span className="text-muted">· {i.mine ? "you" : i.member}</span></span>{rupees(i.line_total)}
            </li>
          ))}
        </ul>
        <Bill subtotal={group.subtotal} discount={group.discount} total={group.total} />
        {group.is_host && open && group.items.length > 0 && (preview ? (
          <div className="mt-3 flex flex-wrap items-center gap-2">
            <Button busy={busy} onClick={confirmOrder}>Confirm order · {rupees(preview.total)}</Button>
            <Button variant="secondary" onClick={() => setPreview(undefined)}>Not yet</Button>
            <span className="text-sm text-muted">About {preview.eta_minutes} min</span>
          </div>
        ) : <Button className="mt-3 w-full" busy={busy} onClick={() => act(async () => { setAskedTwice(false); setPreview(await api.groupPreview(id)); })}>Review order</Button>)}
      </section>

      {open && (!member ? <Join onJoin={(m) => { localStorage.groupMember = JSON.stringify(m); setMember(m); }} /> : (
        <section className="mt-4">
          <div className="flex items-center justify-between">
            <h2 className="font-semibold">Add your dishes, {member.name}</h2>
            <button className="text-sm text-muted underline" onClick={() => { delete localStorage.groupMember; setMember(undefined); }}>Change my details</button>
          </div>
          <ul className="mt-2 space-y-2">
            {group.dishes.map((d) => (
              <li key={d.dish_id} className="card flex items-center gap-3 p-3">
                <VegMark type={d.veg_type} />
                <div className="min-w-0 flex-1">
                  <p className="text-sm font-medium">{d.name}</p>
                  <p className="text-sm text-muted">{rupees(d.price)}{d.allergens.length ? ` · contains ${d.allergens.join(", ").replace("_", " ")}` : ""}</p>
                </div>
                {mine(d.dish_id) ? <Stepper qty={mine(d.dish_id)} busy={busy} onChange={(n) => act(() => api.groupItem(id, member, d.dish_id, n))} />
                  : <Button variant="secondary" disabled={busy} onClick={() => act(() => api.groupItem(id, member, d.dish_id, 1))}>Add</Button>}
              </li>
            ))}
          </ul>
        </section>
      ))}
    </main>
  );
}
