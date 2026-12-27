# Twiggy Genie

Order food from any AI assistant over MCP, or from Twiggy's own chat, Genie. One Node service provides the commerce API, the MCP server at `/mcp`, and the web app.

**Live link:** https://twiggy-genie-tcym.onrender.com (free tier: the first visit after a quiet spell can take up to a minute)

## Run it

Needs Node 22 or later.

```bash
npm install
```

```bash
npm run build
```

```bash
npm start
```

Open http://localhost:3000. With no `DATABASE_URL` it uses an embedded Postgres in `.data/` and seeds it from `data/` on first start. Copy `.env.example` to set a database and a model key, then load it with `set -a; . ./.env; set +a`.

For development, run `npm run dev` and `npm run dev:web` in two terminals.

## Try the demo

On the login screen choose **Try the demo without signing up** for a private guest account. The **Demo** page then runs five scenarios through the real agent: an order with a follow-up edit, allergen and diet traps, a large order, an offer, and a restaurant with hidden instructions.

## Test login

| Email | Password | Profile |
| --- | --- | --- |
| `demo@twiggy.example` | `genie-demo-123` | Vegetarian, peanut allergy, Bengaluru |

## Get an MCP test token

```bash
curl -s -X POST https://twiggy-genie-tcym.onrender.com/api/eval/token -H 'content-type: application/json' -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}'
```

It creates a fresh user with that profile and returns `{"token":"..."}`. Send it as `Authorization: Bearer <token>` to `/mcp`. Signed-in users can also create a token on the **Connect** page, which shows the setup for Claude Desktop, Cursor and MCP Inspector.

```bash
npx @modelcontextprotocol/inspector --cli https://twiggy-genie-tcym.onrender.com/mcp --transport http --header "Authorization: Bearer YOUR_TOKEN" --method tools/list
```

## MCP tools

| Tool | Main arguments |
| --- | --- |
| `search_restaurants` | `has_offer`, `query`, `category`, `cuisine`, `veg`, `max_price`, `min_rating`, `max_eta_minutes`, `min_spice`, `max_spice` |
| `get_menu` | `restaurant_id` |
| `add_to_cart` | `dish_id`, `quantity`, `mode` (`add` or `set`), `replace_cart` |
| `view_cart` | none |
| `preview_order` | none; returns `confirmation_id` |
| `place_order` | `confirmation_id`, `confirm_high_value` (totals above ₹2,000) |
| `track_order` | `order_id` (optional) |
| `cancel_order` | `order_id` |

## Tests and evals

```bash
npm test
```

```bash
npm run evals
```

Set `TEST_DATABASE_URL` to run the tests against a real Postgres.

### Eval results

40 sample intents, end to end through Genie, judged from the dataset rather than from the agent's own claims. Full output: [`evals/results.md`](evals/results.md).

| Metric | Rule-based fallback | Language model |
| --- | --- | --- |
| Task success | 40/40 | 35/40 |
| Constraint violations | 0 | 0 |
| Average tool calls | 3.0 | 2.7 |
| Latency per intent (mean / p95) | 23 / 33 ms | 6.4 / 14.9 s |
| Cost | $0 | free tier (320k tokens in, 3.2k out) |

**Read the first column with care.** The fallback planner is a set of rules written while looking at these intents, so 40/40 shows the pipeline works end to end. It does not show how Genie handles unseen phrasing.

Three intents cannot be met by the dataset (no "Spice House 7" in Bengaluru; no safe dessert under ₹150 in Mumbai or Hyderabad). There, success means saying so and adding nothing.

The model column is `gemini-3.5-flash-lite`, with `gemini-3.1-flash-lite` as backup, on 27 Dec. [`evals/results.md`](evals/results.md) holds this run and lists its five failures. Three ask for a biryani that the city does not have, one is "jain food, gluten free" with no preview, and in one Genie added a dish from another restaurant when the named one was not available (nothing was ordered, because that needs a yes). Runs of this set have scored 35, 38, 37 and 35 out of 40, so expect a few points of variation. It has also been tuned against, so it is not a clean measure of unseen requests. One turn in this run exceeded the step limit and left the cart unchanged.

### Failures found and fixed

- On the live site, "swap the paneer for something less spicy" added one dish six times and kept the old one. Now a dish can be added only once per message, an unfinished turn restores the previous cart, and the prompt spells out how to swap.
- The model asked "shall I add it?" instead of showing a preview, and answered English in Hinglish. The prompt now says to act, because the preview and the "yes" check make acting safe.
- `gemini-flash-latest` was overloaded or timed out on every request. Genie now tries a list of models with a 20 s limit each.

- "no peanuts" was read as an order **for** a peanut dish.
- "th**at** arrives in 30 minutes" matched the "from/at restaurant name" pattern.
- `search_restaurants` returned fields its output schema did not declare, so MCP clients rejected every result.
- Sample intent 5 asks for paneer biryani in Pune, where there is none. Genie now says so and offers the closest safe dish, still behind both confirmations.

## Offers

The dataset has no discounts, so offers are our own addition: every other restaurant has one of three fixed offers (`server/offers.ts`). The discount applies automatically. The ₹2,000 second confirmation uses the price **before** discount, so an offer cannot move a large order under the limit.

## Feature status

| Requirement | Status |
| --- | --- |
| M1 Auth and profile | Done |
| M2 Commerce API, filters, ETA, lifecycle, closed restaurants | Done |
| M3 MCP server with schemas, per-user auth, confirmation | Done, tested with the official SDK client, and with MCP Inspector against the live server (all 8 tools listed, 0 schema errors); not tried in Claude Desktop or Cursor |
| M4 Genie agent | Done, tested with Gemini |
| M5 Guardrails in code | Done |
| M6 Evals | Done |
| G1 Streaming and tool trace | Done |
| G2 Preference memory | Done: "my usual" repeats your most frequent order, with a suggestion chip |
| G3 Live order tracking in chat | Done (SSE) |
| Bonus: voice in and out | Done, using the browser Web Speech API; tried with a microphone |
| Bonus: Hinglish | Partial: Genie handles it through the model; the fallback knows a few words |
| Bonus: more languages | Hindi, Tamil, Telugu, Kannada, Marathi and Bengali can be chosen for replies and voice; the fixed messages written in code stay in English |
| Bonus: group orders from a shared link | Done: friends join without an account, each with their own diet and allergens; only the host can order |
| Bonus: time-of-day suggestions | Done |
| Extra: separate chats with history, offer and order-problem answers in Genie | Done |
| Extra: offers, arrival countdown, guided MCP setup (also answered by Genie in chat), demo scenarios | Done |

## Deploy

`Dockerfile` and `render.yaml` are included. Set `DATABASE_URL` (Neon or similar), `LLM_API_KEY` and `PUBLIC_URL`. A free instance that sleeps will make the first request slow, and the order simulator pauses while it sleeps, then catches up.

## AI usage log

| Tool | Used for |
| --- | --- |
| Claude Code | Planning, and writing the backend, frontend, tests, eval script and these documents, from my instructions |
| Lovable | An early frontend attempt that ran out of credits; none of its code is in this repository |
