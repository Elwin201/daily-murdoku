import { fileURLToPath } from "node:url";
import { createLocalServer } from "./local-server.js";

// Serveert de gebouwde site uit public/ op deze machine: `npm run serve`, na een build. Met
// BASE_PATH (bijvoorbeeld "/daily-murdoku/") onder die submap, zoals productie op GitHub Pages
// (UI-BUILD, besluit V83); zonder BASE_PATH op de root.
const root = fileURLToPath(new URL("../public/", import.meta.url));
const port = Number(process.env.PORT ?? 4173);
const basePath = process.env.BASE_PATH ?? "/";

let server: ReturnType<typeof createLocalServer>;
try {
  server = createLocalServer(root, basePath);
} catch {
  console.error(`BASE_PATH is geen bruikbare submap: verwacht een pad dat met "/" begint en eindigt, zoals "/daily-murdoku/".`);
  process.exit(1);
}
server.listen(port, "127.0.0.1", () => {
  console.log(`Site uit ${root} staat op http://127.0.0.1:${port}${basePath}`);
});
