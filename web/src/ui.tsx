import { Loader2, Minus, Plus, RotateCw, X } from "lucide-react";
import { useCallback, useEffect, useState, type ButtonHTMLAttributes, type ReactNode } from "react";

export const cx = (...c: (string | false | null | undefined)[]) => c.filter(Boolean).join(" ");
export const rupees = (n: number) => `₹${n.toLocaleString("en-IN")}`;

export function Button({ variant = "primary", busy, className, children, ...props }:
  ButtonHTMLAttributes<HTMLButtonElement> & { variant?: "primary" | "secondary" | "ghost"; busy?: boolean }) {
  return (
    <button {...props} disabled={busy || props.disabled} className={cx(
      "inline-flex h-10 items-center justify-center gap-2 rounded-lg px-4 text-sm font-medium transition-colors disabled:opacity-50 disabled:cursor-not-allowed",
      variant === "primary" && "bg-accent text-white hover:bg-accent-hover",
      variant === "secondary" && "border border-line bg-surface hover:bg-soft",
      variant === "ghost" && "hover:bg-soft", className)}>
      {busy && <Loader2 className="size-4 animate-spin" />}
      {children}
    </button>
  );
}

export function Toggle({ label, checked, onChange }: { label: string; checked: boolean; onChange: (v: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={checked} onClick={() => onChange(!checked)} className="inline-flex h-10 items-center gap-2 text-sm">
      <span className={cx("relative h-5 w-9 rounded-full transition-colors", checked ? "bg-accent" : "bg-line")}>
        <span className={cx("absolute top-0.5 left-0.5 size-4 rounded-full bg-white transition-transform", checked && "translate-x-4")} />
      </span>
      {label}
    </button>
  );
}

export function Segmented({ options, value, onChange }: { options: [string, string][]; value: string; onChange: (v: string) => void }) {
  return (
    <div role="radiogroup" className="flex rounded-lg border border-line bg-soft p-1">
      {options.map(([v, label]) => (
        <button type="button" key={v} role="radio" aria-checked={value === v} onClick={() => onChange(v)}
          className={cx("h-8 flex-1 rounded-md px-2 text-sm transition-colors", value === v ? "bg-surface font-medium shadow-xs" : "text-muted")}>
          {label}
        </button>
      ))}
    </div>
  );
}

export function Stepper({ qty, onChange, busy }: { qty: number; onChange: (n: number) => void; busy?: boolean }) {
  return (
    <div className="inline-flex h-9 items-center rounded-lg border border-accent text-accent">
      <button aria-label="Decrease quantity" disabled={busy} onClick={() => onChange(qty - 1)} className="grid size-9 place-items-center"><Minus className="size-4" /></button>
      <span className="w-6 text-center text-sm font-semibold tabular-nums">{busy ? <Loader2 className="mx-auto size-4 animate-spin" /> : qty}</span>
      <button aria-label="Increase quantity" disabled={busy} onClick={() => onChange(qty + 1)} className="grid size-9 place-items-center"><Plus className="size-4" /></button>
    </div>
  );
}

export function VegMark({ type }: { type: "veg" | "egg" | "nonveg" }) {
  const colour = { veg: "border-green-700 bg-green-700", egg: "border-yellow-600 bg-yellow-600", nonveg: "border-red-700 bg-red-700" }[type];
  return (
    <span title={{ veg: "Vegetarian", egg: "Contains egg", nonveg: "Non-vegetarian" }[type]}
      className={cx("inline-grid size-3.5 shrink-0 place-items-center rounded-[3px] border", colour.split(" ")[0])}>
      <span className={cx("size-1.5 rounded-full", colour.split(" ")[1])} />
    </span>
  );
}

export const Skeleton = ({ className }: { className?: string }) => <div className={cx("animate-pulse rounded-lg bg-soft", className)} />;
export const Skeletons = ({ n = 6, className = "h-32" }) => <>{Array.from({ length: n }, (_, i) => <Skeleton key={i} className={className} />)}</>;

export function Empty({ title, children }: { title: string; children?: ReactNode }) {
  return <div className="card col-span-full px-6 py-12 text-center"><p className="font-medium">{title}</p><div className="mt-2 text-sm text-muted">{children}</div></div>;
}
export function ErrorState({ message, retry }: { message: string; retry: () => void }) {
  return <Empty title={message}><Button variant="secondary" className="mt-2" onClick={retry}><RotateCw className="size-4" />Try again</Button></Empty>;
}

export function Drawer({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: ReactNode }) {
  useEffect(() => {
    const esc = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    addEventListener("keydown", esc);
    return () => removeEventListener("keydown", esc);
  }, [onClose]);
  if (!open) return null;
  return (
    <div className="fixed inset-0 z-40 flex items-end justify-end bg-black/40 md:items-stretch" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={title} onClick={(e) => e.stopPropagation()}
        className="enter flex max-h-[85dvh] w-full flex-col rounded-t-xl bg-surface md:max-h-none md:w-96 md:rounded-none md:border-l md:border-line">
        <div className="flex items-center justify-between border-b border-line px-4 py-2">
          <h2 className="font-semibold">{title}</h2>
          <button aria-label="Close" onClick={onClose} className="grid size-10 place-items-center rounded-lg hover:bg-soft"><X className="size-5" /></button>
        </div>
        <div className="overflow-y-auto p-4">{children}</div>
      </div>
    </div>
  );
}

/** Loading, data and retry for one request. */
export function useLoad<T>(load: () => Promise<T>, deps: unknown[]) {
  const [state, setState] = useState<{ data?: T; error?: string; loading: boolean }>({ loading: true });
  const [attempt, setAttempt] = useState(0);
  const run = useCallback(load, deps);
  useEffect(() => {
    let live = true;
    setState((s) => ({ ...s, loading: true, error: undefined }));
    run().then((data) => live && setState({ data, loading: false }), (e) => live && setState({ error: e.message, loading: false }));
    return () => { live = false; };
  }, [run, attempt]);
  return { ...state, retry: () => setAttempt((a) => a + 1), setData: (data: T) => setState({ data, loading: false }) };
}
