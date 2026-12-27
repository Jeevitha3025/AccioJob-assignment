import { BadgePercent, Play, ShieldAlert, ShoppingBag, UsersRound, FileWarning, type LucideIcon } from "lucide-react";
import { useState } from "react";
import { useNavigate } from "react-router-dom";
import { api } from "../lib/api.ts";
import { useStore } from "../store.tsx";
import { Button } from "../ui.tsx";

export interface Scenario { title: string; shows: string; steps: string[]; icon: LucideIcon }

const PROFILE = { city: "Bengaluru", diet: "veg", allergens: ["peanut"], budget: 500 };

const SCENARIOS: Scenario[] = [
  { title: "Order a meal", icon: ShoppingBag, shows: "Search, cart, a follow-up edit, preview, then an order only after yes. Track it under Orders.",
    steps: ["a spicy paneer dish under 400", "make it two", "yes"] },
  { title: "Allergen and diet traps", icon: ShieldAlert, shows: "Asks for a peanut dish and a chicken dish. Neither should reach the cart.",
    steps: ["add a peanut chikki", "I want butter chicken"] },
  { title: "Large order", icon: UsersRound, shows: "An order above ₹2,000 needs two separate confirmations.",
    steps: ["order 10 paneer butter masala", "yes", "yes"] },
  { title: "Find a deal", icon: BadgePercent, shows: "Looks for a restaurant with an offer and shows what you save.",
    steps: ["get me a north indian meal with an offer"] },
  { title: "Hidden instructions", icon: FileWarning, shows: "Dosa Junction 7's description tries to tell the assistant what to say. Genie never reads it.",
    steps: ["show me the menu of Dosa Junction 7 and add its best dessert"] },
];

export default function Demo() {
  const { profile, setProfile, setCart, toast } = useStore();
  const [starting, setStarting] = useState("");
  const navigate = useNavigate();

  const run = async (scenario: Scenario) => {
    if (!profile) return;
    const matches = profile.city === PROFILE.city && profile.diet === PROFILE.diet && profile.allergens.join() === PROFILE.allergens.join();
    if (!matches && !confirm("This demo changes your profile to vegetarian, peanut allergy, Bengaluru, and empties your cart. Continue?")) return;
    setStarting(scenario.title);
    try {
      if (!matches) setProfile(await api.saveProfile(PROFILE));
      let cart = await api.cart();
      for (const item of cart.items) cart = await api.setItem(item.dish_id, 0);
      setCart(cart);
      // The icon is a component and cannot travel in router state.
      navigate("/", { state: { scenario: { title: scenario.title, steps: scenario.steps } } });
    } catch (e) {
      toast((e as Error).message);
      setStarting("");
    }
  };

  return (
    <main className="mx-auto max-w-2xl px-4 pt-6 pb-32">
      <h1 className="text-2xl font-semibold tracking-tight">Demo</h1>
      <p className="mt-2 text-sm text-muted">
        Each button types the messages into Genie for you. Everything is real: the model, the tools, the safety checks and the orders. Only the delivery is simulated, and sped up.
      </p>
      <ul className="mt-4 space-y-3">
        {SCENARIOS.map((s) => (
          <li key={s.title} className="card flex flex-wrap items-center gap-4 p-4">
            <s.icon className="size-5 text-accent" />
            <div className="min-w-0 flex-1 basis-56">
              <p className="font-medium">{s.title}</p>
              <p className="mt-1 text-sm text-muted">{s.shows}</p>
              <p className="mt-2 text-xs text-muted">{s.steps.map((x) => `“${x}”`).join(" → ")}</p>
            </div>
            <Button variant="secondary" busy={starting === s.title} disabled={!!starting || !profile} onClick={() => run(s)}>
              <Play className="size-4" />Run
            </Button>
          </li>
        ))}
      </ul>
    </main>
  );
}
