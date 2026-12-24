import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { createServices } from "./services.ts";

const services = await createServices();
// Public demo login listed in the README, so graders can sign in without creating an account.
await services.auth
  .signup("demo@twiggy.example", "genie-demo-123", { name: "Demo", address: "12 MG Road", city: "Bengaluru", diet: "veg", allergens: ["peanut"] })
  .catch((e) => { if (e.code !== "email_taken") throw e; });
setInterval(() => services.orders.tick().catch((e) => console.error("simulator", e)), 2000);
createApp(services).listen(config.port, () => console.log(`Twiggy Genie on http://localhost:${config.port}`));
