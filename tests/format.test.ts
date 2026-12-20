import { describe, expect, it } from "vitest";
import { escapeHtml, formatMessage, speakable } from "../src/ui/format";

describe("formatMessage", () => {
  it("escapes HTML before applying markup", () => {
    expect(formatMessage("<img src=x onerror=alert(1)> **hi**")).toBe("<p>&lt;img src=x onerror=alert(1)&gt; <strong>hi</strong></p>");
  });
  it("renders bullets, bold, italics and code", () => {
    const html = formatMessage("Plan:\n- **one**\n- *two* `x`");
    expect(html).toBe("<p>Plan:</p><ul><li><strong>one</strong></li><li><em>two</em> <code>x</code></li></ul>");
  });
  it("strips markup for speech", () => {
    expect(speakable("- **Bold** `code`")).toBe("Bold code");
  });
  it("escapes quotes", () => {
    expect(escapeHtml(`"a" & 'b'`)).toBe("&quot;a&quot; &amp; &#39;b&#39;");
  });
});
