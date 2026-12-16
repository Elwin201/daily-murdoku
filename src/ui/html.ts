/*
 * HTML opbouwen als tekst. Deze code draait ook in de browser: ze gebruikt geen DOM en geen
 * Node-module.
 */

const HTML_ESCAPES: Record<string, string> = {
  "&": "&amp;",
  "<": "&lt;",
  ">": "&gt;",
  '"': "&quot;",
  "'": "&#39;",
};

/** Maakt tekst veilig voor HTML, als inhoud van een element en als waarde van een attribuut tussen aanhalingstekens. */
export function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (char) => HTML_ESCAPES[char] ?? char);
}
