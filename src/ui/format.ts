/** Tiny, safe markdown subset for chat: paragraphs, "- " / "1." bullets, **bold**, *italic*, `code`, [links](https://…). */
export function escapeHtml(s: string) {
  return s.replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]!);
}

function inline(s: string) {
  return escapeHtml(s)
    // links first (http/https only; the URL is already HTML-escaped), so ** inside link text still works
    .replace(/\[([^\]]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/g, '<a href="$2" target="_blank" rel="noreferrer">$1</a>')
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
    const m = /^\s*(?:[-•*]|\d{1,2}[.)])\s+(.*)$/.exec(line);
    if (m) { (list ??= []).push(m[1]); continue; }
    flush();
    const h = /^\s{0,3}#{1,6}\s+(.*)$/.exec(line); // headings read as a bold line in a chat bubble
    if (h) out.push(`<p><strong>${inline(h[1].replace(/\*\*/g, ""))}</strong></p>`);
    else if (line.trim() && !/^\s*```/.test(line)) out.push(`<p>${inline(line)}</p>`);
  }
  flush();
  return out.join("");
}

/** Plain text as it would be spoken (markup removed), used for lip sync. */
export function speakable(text: string) {
  return text
    .replace(/\[([^\]]+)\]\((https?:\/\/(?:[^\s()]|\([^\s()]*\))+)\)/g, "$1")
    .replace(/[*`#]/g, "")
    .replace(/^\s*(?:[-•]|\d{1,2}[.)])\s+/gm, "");
}
