import { createApp } from "./app.ts";
import { config } from "./config.ts";
import { createServices } from "./services.ts";

const services = await createServices();
setInterval(() => services.orders.tick().catch((e) => console.error("simulator", e)), 2000);
createApp(services).listen(config.port, () => console.log(`Twiggy Genie on http://localhost:${config.port}`));
