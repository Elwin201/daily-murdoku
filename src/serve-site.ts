import { fileURLToPath } from "node:url";
import { createLocalServer } from "./local-server.js";

// Serveert de gebouwde site uit public/ op deze machine: `npm run serve`, na een build.
const root = fileURLToPath(new URL("../public/", import.meta.url));
const port = Number(process.env.PORT ?? 4173);

createLocalServer(root).listen(port, "127.0.0.1", () => {
  console.log(`Site uit ${root} staat op http://127.0.0.1:${port}/`);
});
