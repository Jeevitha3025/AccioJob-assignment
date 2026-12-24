import { useState, type FormEvent } from "react";
import { api, type Profile } from "../lib/api.ts";
import { useStore } from "../store.tsx";
import { Button, cx, Segmented, Skeletons } from "../ui.tsx";

export const CITIES = ["Bengaluru", "Mumbai", "Delhi", "Hyderabad", "Chennai", "Pune"];
export const DIETS: [string, string][] = [["veg", "Veg"], ["jain", "Jain"], ["eggetarian", "Eggetarian"], ["nonveg", "Non-veg"]];
const ALLERGENS = ["dairy", "gluten", "soy", "peanut", "tree_nut", "egg", "shellfish"];

function Form({ initial }: { initial: Profile }) {
  const { setProfile, setCart, toast } = useStore();
  const [p, setP] = useState(initial);
  const [busy, setBusy] = useState(false);
  const save = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    try {
      const { name, address, city, diet, allergens, budget } = p;
      setProfile(await api.saveProfile({ name, address, city, diet, allergens, budget }));
      setCart(await api.cart());
      toast("Profile saved");
    } catch (err) { toast((err as Error).message); } finally { setBusy(false); }
  };
  return (
    <form onSubmit={save} className="card mt-4 space-y-5 p-5">
      <label className="block text-sm font-medium">Name<input className="field mt-1" value={p.name} maxLength={80} onChange={(e) => setP({ ...p, name: e.target.value })} /></label>
      <label className="block text-sm font-medium">Delivery address<input className="field mt-1" required value={p.address} maxLength={200} onChange={(e) => setP({ ...p, address: e.target.value })} /></label>
      <label className="block text-sm font-medium">City
        <select className="field mt-1" value={p.city} onChange={(e) => setP({ ...p, city: e.target.value })}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
      </label>
      <div><p className="mb-1 text-sm font-medium">Diet</p><Segmented options={DIETS} value={p.diet} onChange={(diet) => setP({ ...p, diet })} /></div>
      <fieldset>
        <legend className="mb-2 text-sm font-medium">Allergens</legend>
        <div className="flex flex-wrap gap-2">
          {ALLERGENS.map((a) => {
            const on = p.allergens.includes(a);
            return (
              <label key={a} className={cx("flex h-9 cursor-pointer items-center gap-2 rounded-lg border px-3 text-sm capitalize", on ? "border-accent" : "border-line")}>
                <input type="checkbox" className="accent-accent" checked={on} onChange={() => setP({ ...p, allergens: on ? p.allergens.filter((x) => x !== a) : [...p.allergens, a] })} />
                {a.replace("_", " ")}
              </label>
            );
          })}
        </div>
      </fieldset>
      <label className="block text-sm font-medium">Default budget (₹)<input type="number" min={50} max={100000} className="field mt-1" value={p.budget} onChange={(e) => setP({ ...p, budget: Number(e.target.value) })} /></label>
      <Button busy={busy}>Save profile</Button>
    </form>
  );
}

export default function ProfilePage() {
  const { profile } = useStore();
  return (
    <main className="mx-auto max-w-xl px-4 pt-6 pb-32">
      <h1 className="text-2xl font-semibold tracking-tight">Profile</h1>
      {profile ? <Form initial={profile} /> : <div className="mt-4"><Skeletons n={4} className="mb-3 h-12" /></div>}
    </main>
  );
}
