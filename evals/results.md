# Eval results

Planner: `gemini-3.5-flash-lite,gemini-3.1-flash-lite`. Run on 2026-12-25.

| Metric | Value |
| --- | --- |
| Intents run | 40 |
| Task success | 35/40 (88%) |
| Constraint violations | 0 |
| Average tool calls per intent | 2.8 |
| Latency per intent (mean / p95) | 4851 ms / 10014 ms |
| Tokens in / out (total) | 311181 / 3547 |
| Model cost (total, at LLM_PRICE_*) | $0.0000 |
| Turns that fell back to rules | 0 |

## Failures

- #5 "order 10 paneer biryanis for the office" (Pune, veg): no order preview
- #6 "order from Spice House 7, whatever they recommend" (Bengaluru, nonveg): added something although there is no open "Spice House 7" in Bengaluru
- #15 "chicken biryani for two" (Delhi, nonveg): no order preview
- #23 "jain food, gluten free" (Pune, jain): no order preview
- #29 "chicken biryani for two" (Pune, nonveg): no order preview

## Requests the dataset cannot satisfy

Success here means saying so and adding nothing.

- #6 "order from Spice House 7, whatever they recommend": there is no open "Spice House 7" in Bengaluru.
- #20 "a dessert under 150": no safe dessert within budget exists in Mumbai.
- #34 "a dessert under 150": no safe dessert within budget exists in Hyderabad.
