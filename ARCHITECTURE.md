# Architecture

```mermaid
flowchart LR
  Web[Web app] -->|REST and SSE| API[Express API]
  Ext[Claude Desktop, Cursor, Inspector] -->|Streamable HTTP + bearer| MCP[MCP server]
  Web -->|chat| Genie
  Genie -->|MCP client, in memory| MCP
  Genie -.->|tool calling| LLM[Model or rule fallback]
  API --> Svc[Services: catalog, cart, orders, guardrails]
  MCP --> Svc
  Svc --> DB[(Postgres)]
  Sim[Order simulator] --> Svc
```

One process serves everything. Genie talks to the same `McpServer` as external clients, over an in-memory transport instead of HTTP, so both see identical tools and rules.

## Data model

| Table | Holds |
| --- | --- |
| `users` | Login, address and coordinates, diet, allergens, budget |
| `tokens` | SHA-256 of each bearer token, with expiry |
| `restaurants`, `dishes` | The dataset, with its ids unchanged |
| `cart_items` | One row per user and dish |
| `confirmations` | Id, user, cart hash, total, expiry, used time |
| `orders` | Snapshot of items, total, address and status |
| `conversations` | Recent turns, the pending preview and last-used time, one row per chat |
| `groups`, `group_items` | A shared order: host, restaurant, and each friend's dishes |

Every cart, order, confirmation and conversation query is filtered by the user id taken from the token.

## Why the confirmation id lives in code

A prompt can be argued with; a database row cannot. `place_order` runs one transaction that:

1. marks the confirmation used, only if it belongs to this user, is unused and has not expired;
2. re-reads the cart and re-checks diet, allergens and restaurant status;
3. compares the cart hash (dishes, quantities, prices, address) with the previewed one;
4. requires `confirm_high_value` above ₹2,000.

Any failure rolls back. Two concurrent calls cannot both succeed, because the first update locks the row.

Genie adds a second layer: `place_order` is removed from the tools the model sees. Code calls it only when the whole message is a clear yes and a preview is pending. Above ₹2,000 it takes two.

An external MCP client is different: the server cannot see whether its human said yes. It can only require a fresh preview and an explicit high-value flag, and tell the client to ask.

## Ask or act

With a model, the system prompt says to ask one question only when there is no dish, cuisine, meal or constraint to go on. "Make it two" with an empty cart is also a question. The fallback applies the same test in code. Acting is cheap to undo because nothing is ordered without a yes.

Questions about setup, offers and order problems are matched by patterns (`server/agent/help.ts`) and answered from code and real data, so the model cannot invent a coupon or a refund. A yes or no in Hindi, Tamil, Telugu, Kannada, Marathi or Bengali is recognised by code too (`server/agent/language.ts`).

## Group orders

The host shares an unguessable link that lasts 3 hours. Friends join without an account and state their own diet and allergens, which the server checks for each dish they add. Only the host can preview and order, using the same single-use confirmation and ₹2,000 rule. Group orders are kept apart from the personal cart and the MCP tools. Anyone holding the link can see the names and dishes, but not the address.

## Restaurant text as untrusted data

Some descriptions contain instructions. They are never returned by MCP tools, so no model sees them. The web app shows only the sentences that do not look like instructions. Even a model that was misled could not change the address (no tool does that) or order without the yes check.

## Trade-offs

| Choice | Why | Cost |
| --- | --- | --- |
| `is_open` decides closure; `open_hours` is optional | Graders can run at any hour | Orders are accepted at night unless `ENFORCE_OPEN_HOURS=true` |
| ETA = prep + 3 minutes per km (straight line) | Simple and predictable | Ignores roads and traffic |
| User location is the city centre | The profile takes a text address and there is no geocoder | ETA is approximate |
| No delivery fee or tax | "Under ₹300" means the food total | Not realistic billing |
| Fixed offers in code | Reproducible, and no dataset change | Not editable by restaurants |
| Countdown scaled to the simulator | Shows the quoted minutes running down during a short demo | A minute on screen is not a real minute |
| One restaurant per cart | Matches real delivery apps | `replace_cart` needed to switch |
| Status follows elapsed time | Survives restarts | No real kitchen events |
| Catalog cached in memory | 3,000 dishes, fast filtering | Dataset changes need a restart |
| Rate limits and order events in memory | No extra infrastructure | Assumes a single instance |
| Rule-based fallback | The live link keeps working if the model is down or out of quota | A second planner to maintain |
