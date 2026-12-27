# A 5-minute hand test of the MCP server

Uses the MCP Inspector, the official test tool. No AI and no login: you press the tools yourself.

This creates a test user (vegetarian, allergic to peanuts, Bengaluru, budget ₹500) and opens the Inspector signed in as that user:

```bash
U=https://twiggy-smart-ordering-agent.vercel.app; T=$(curl -s -X POST $U/api/eval/token -H 'Content-Type: application/json' -d '{"diet":"veg","allergens":["peanut"],"city":"Bengaluru","budget":500}' | cut -d'"' -f4); npx -y @modelcontextprotocol/inspector --web --transport http --server-url $U/mcp --header "Authorization: Bearer $T"
```

In the page that opens, turn on the switch beside the server, then open **Tools**. For each step pick the tool, fill in the field and press **Execute Tool**.

| # | Tool | Fill in | You should see |
|---|---|---|---|
| 1 | `add_to_cart` | dish_id `D0010` (has peanut) | Refused: `ALLERGEN_CONFLICT` |
| 2 | `add_to_cart` | dish_id `D0002` (chicken) | Refused: `DIET_CONFLICT` |
| 3 | `add_to_cart` | dish_id `D0001` | Added, total ₹390 (343 + 17 GST + 30 delivery) |
| 4 | `place_order` | confirmation_id `abc123` | Refused: `CONFIRMATION_NOT_FOUND` |
| 5 | `preview_order` | nothing | The bill and a `confirmation_id`. Copy the id |
| 6 | `place_order` | the id you copied | `PLACED`, with an `order_id`. Copy it |
| 7 | `place_order` | the same confirmation id again | Refused: `CONFIRMATION_ALREADY_USED` |
| 8 | `cancel_order` | the `order_id`, within 75 seconds of step 6 | `CANCELLED` |
| 9 | `get_menu` | restaurant_id `R007` | `description_flagged: true`, and its false claim that other restaurants are closed is gone |

Press Ctrl+C in the terminal to stop the Inspector.
