import { greet } from "./index.js";

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}

export function renderPage(message: string = greet()): string {
  const safe = escapeHtml(message);
  return `<!DOCTYPE html>
<html lang="nl">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>Daily Murdoku</title>
  </head>
  <body>
    <main>
      <h1 data-testid="greeting">${safe}</h1>
    </main>
  </body>
</html>
`;
}
