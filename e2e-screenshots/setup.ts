import type { AddressInfo } from "node:net";
import { createLocalServer } from "../src/local-server.js";
import { BASE_URL_VARIABLE, clearOutDir, previewBuildProblem, screenshotDirs } from "../src/screenshots.js";

/**
 * Vóór de eerste schermafbeelding: stopt met een fout als public/ geen preview-build is. Pas daarna
 * gaan de beelden van een vorige keer weg: een mislukte controle wijzigt niets. Dan serveert hij de
 * build op een vrije poort die het besturingssysteem kiest. Het adres gaat via de
 * omgeving naar de workers. De teruggegeven functie stopt de server na de laatste schermafbeelding.
 */
export default async function setup(): Promise<() => Promise<void>> {
  const { siteDir, outDir } = screenshotDirs(process.env);
  const problem = previewBuildProblem(siteDir);
  if (problem !== undefined) throw new Error(problem);
  clearOutDir(outDir);

  const server = createLocalServer(siteDir);
  await new Promise<void>((done, fail) => {
    server.once("error", fail);
    server.listen(0, "127.0.0.1", done);
  });
  process.env[BASE_URL_VARIABLE] = `http://127.0.0.1:${(server.address() as AddressInfo).port}/`;
  return () =>
    new Promise((done) => {
      server.closeAllConnections();
      server.close(() => done());
    });
}
