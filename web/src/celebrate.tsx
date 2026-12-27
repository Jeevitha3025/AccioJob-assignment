import { PartyPopper } from "lucide-react";
import { useEffect, useRef, useState } from "react";
import { rupees } from "./ui.tsx";

const COLOURS = ["bg-accent", "bg-yellow-500", "bg-green-500", "bg-ink"];
const PIECES = Array.from({ length: 36 }, (_, i) => ({
  left: (i * 29) % 100, delay: (i % 9) * 60, drift: ((i * 17) % 80) - 40, colour: COLOURS[i % COLOURS.length],
}));

/** A short burst when a cart starts qualifying for a discount. */
export function Celebrate({ discount }: { discount: number | undefined }) {
  const before = useRef<number>(undefined);
  const [saved, setSaved] = useState(0);
  useEffect(() => {
    // The first value is the cart as loaded, which is not news.
    if (discount === undefined) return;
    if (before.current === 0 && discount > 0) setSaved(discount);
    if (discount === 0) setSaved(0);
    before.current = discount;
  }, [discount]);
  useEffect(() => {
    if (!saved) return;
    const t = setTimeout(() => setSaved(0), 2600);
    return () => clearTimeout(t);
  }, [saved]);
  if (!saved) return null;
  return (
    <div className="pointer-events-none fixed inset-0 z-50 overflow-hidden" role="status">
      {PIECES.map((p, i) => (
        <span key={i} className={`confetti absolute -top-3 h-3 w-2 rounded-sm motion-reduce:hidden ${p.colour}`}
          style={{ left: `${p.left}%`, animationDelay: `${p.delay}ms`, ["--drift" as string]: `${p.drift}px` }} />
      ))}
      <div className="enter absolute inset-x-0 top-1/3 mx-auto w-fit rounded-xl border border-accent bg-surface px-6 py-4 text-center shadow-lg">
        <PartyPopper className="mx-auto size-7 text-accent" />
        <p className="mt-2 text-lg font-semibold">Hurrah! You saved {rupees(saved)}</p>
        <p className="text-sm text-muted">Offer applied to your cart</p>
      </div>
    </div>
  );
}
