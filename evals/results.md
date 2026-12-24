# Eval results

Planner: `rules` (deterministic fallback, no model). Run on 2026-12-24.

| Metric | Value |
| --- | --- |
| Intents run | 40 |
| Task success | 40/40 (100%) |
| Constraint violations | 0 |
| Average tool calls per intent | 3.0 |
| Latency per intent (mean / p95) | 23 ms / 33 ms |
| Model cost (total) | $0.0000 |
| Turns that fell back to rules | 0 |

## Failures

None.

## Requests the dataset cannot satisfy

Success here means saying so and adding nothing.

- #6 "order from Spice House 7, whatever they recommend": there is no open "Spice House 7" in Bengaluru.
- #20 "a dessert under 150": no safe dessert within budget exists in Mumbai.
- #34 "a dessert under 150": no safe dessert within budget exists in Hyderabad.
