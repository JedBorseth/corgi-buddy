/** Tiny, safe markdown subset for chat: paragraphs, "- " bullets, **bold**, *italic*, `code`. */
export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function inline(s: string) {
  return escapeHtml(s)
    .replace(/`([^`]+)`/g, "<code>$1</code>")
    .replace(/\*\*([^*]+)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[^*])\*([^*\s][^*]*)\*/g, "$1<em>$2</em>");
}

export function formatMessage(text: string): string {
  const out: string[] = [];
  let list: string[] | null = null;
  const flush = () => { if (list) { out.push(`<ul>${list.map((li) => `<li>${inline(li)}</li>`).join("")}</ul>`); list = null; } };
  for (const raw of text.split("\n")) {
    const line = raw.trimEnd();
    const m = /^\s*[-•]\s+(.*)$/.exec(line);
    if (m) { (list ??= []).push(m[1]); continue; }
    flush();
    if (line.trim()) out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return out.join("");
}

/** Plain text as it would be spoken (markup removed), used for lip sync. */
export function speakable(text: string) {
  return text.replace(/[*`]/g, "").replace(/^\s*[-•]\s+/gm, "");
}
