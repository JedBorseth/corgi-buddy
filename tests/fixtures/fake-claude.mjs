// Stand-in for the `claude` CLI in tests. Behaviour comes from FAKE_CLAUDE_MODE.
const mode = process.env.FAKE_CLAUDE_MODE ?? "ok";
const args = process.argv.slice(2);
const out = (o) => process.stdout.write(JSON.stringify(o) + "\n");
let prompt = "";
process.stdin.setEncoding("utf8");
process.stdin.on("data", (d) => (prompt += d));
process.stdin.on("end", async () => {
  const resume = args.includes("--resume") ? args[args.indexOf("--resume") + 1] : null;
  if (mode === "missing" || resume === "00000000-0000-4000-8000-000000000000") {
    process.stderr.write(`No conversation found with session ID: ${resume}\n`);
    process.exit(1);
  }
  const sid = resume ?? "11111111-2222-4333-8444-555555555555";
  out({ type: "system", subtype: "init", session_id: sid, tools: [] });
  if (mode === "auth") { out({ type: "result", subtype: "success", is_error: true, result: "Not logged in · Please run /login", session_id: sid }); return; }
  out({ type: "stream_event", session_id: sid, event: { type: "content_block_start", content_block: { type: "text" } } });
  for (const t of ["Hi ", "there"]) out({ type: "stream_event", session_id: sid, event: { type: "content_block_delta", delta: { type: "text_delta", text: t } } });
  out({ type: "assistant", session_id: sid, message: { content: [{ type: "text", text: "Hi there" }] } });
  if (mode === "tool") {
    out({ type: "stream_event", session_id: sid, event: { type: "content_block_start", content_block: { type: "tool_use", name: "WebSearch" } } });
    out({ type: "assistant", session_id: sid, message: { content: [{ type: "tool_use", name: "WebSearch" }] } });
    out({ type: "stream_event", session_id: sid, event: { type: "content_block_delta", delta: { type: "text_delta", text: "Found it." } } });
  }
  if (mode === "echo") out({ type: "stream_event", session_id: sid, event: { type: "content_block_delta", delta: { type: "text_delta", text: ` |args=${args.join(" ")}|prompt=${prompt}` } } });
  if (mode === "slow") { setInterval(() => out({ type: "stream_event", session_id: sid, event: { type: "content_block_delta", delta: { type: "text_delta", text: "." } } }), 50); return; }
  out({ type: "result", subtype: "success", is_error: false, result: "Hi there", session_id: sid });
});
