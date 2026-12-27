import { useState, type FormEvent } from "react";
import { api, session } from "../lib/api.ts";
import { Button, Segmented } from "../ui.tsx";
import { CITIES, DIETS } from "./Profile.tsx";

export default function Auth() {
  const [mode, setMode] = useState("login");
  const [f, setF] = useState({ email: "", password: "", name: "", address: "", city: "Bengaluru", diet: "veg" });
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const signup = mode === "signup";

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setBusy(true);
    setError("");
    try {
      const { token } = await (signup ? api.signup(f) : api.login({ email: f.email, password: f.password }));
      session.token = token;
      location.assign(signup ? "/profile" : "/");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const tryDemo = async () => {
    setBusy(true);
    try {
      session.token = (await api.demoToken({ name: "Guest", address: "12 MG Road", city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 })).token;
      location.assign("/demo");
    } catch (err) {
      setError((err as Error).message);
      setBusy(false);
    }
  };
  const field = (key: keyof typeof f, label: string, type = "text", extra: object = {}) => (
    <label className="block text-sm font-medium">{label}
      <input className="field mt-1" type={type} required value={f[key]} onChange={(e) => setF({ ...f, [key]: e.target.value })} {...extra} />
    </label>
  );

  return (
    <main className="mx-auto flex min-h-dvh max-w-sm flex-col justify-center px-4 py-8">
      <p className="text-2xl font-bold tracking-tight">Twiggy <span className="text-accent">Genie</span></p>
      <p className="mt-1 mb-6 text-sm text-muted">Order food by saying what you want.</p>
      <Segmented options={[["login", "Log in"], ["signup", "Sign up"]]} value={mode} onChange={(m) => { setMode(m); setError(""); }} />
      <form onSubmit={submit} className="card mt-4 space-y-4 p-5">
        {signup && field("name", "Name")}
        {field("email", "Email", "email", { autoComplete: "email" })}
        {field("password", "Password", "password", { minLength: 8, autoComplete: signup ? "new-password" : "current-password" })}
        {signup && (
          <>
            {field("address", "Delivery address")}
            <label className="block text-sm font-medium">City
              <select className="field mt-1" value={f.city} onChange={(e) => setF({ ...f, city: e.target.value })}>{CITIES.map((c) => <option key={c}>{c}</option>)}</select>
            </label>
            <div><p className="mb-1 text-sm font-medium">Diet</p><Segmented options={DIETS} value={f.diet} onChange={(diet) => setF({ ...f, diet })} /></div>
          </>
        )}
        {error && <p role="alert" className="text-sm text-red-700 dark:text-red-400">{error}</p>}
        <Button className="w-full" busy={busy}>{signup ? "Create account" : "Log in"}</Button>
      </form>
      <Button variant="secondary" className="mt-3 w-full" busy={busy} onClick={tryDemo}>Try the demo without signing up</Button>
      <p className="mt-2 text-center text-xs text-muted">A private guest account: vegetarian, peanut allergy, Bengaluru.</p>
    </main>
  );
}
