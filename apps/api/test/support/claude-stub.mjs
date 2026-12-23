/**
 * A local stand-in for the Claude Messages API and a place search. It checks the plumbing (request
 * shape, usage accounting, limits, fallbacks); it says nothing about how good real answers are.
 */
import { createServer } from "node:http";

export async function startClaudeStub() {
  const requests = [];
  /** replies are taken in order; a function gets the request body */
  const queue = [];
  const places = new Map();

  const server = createServer(async (req, res) => {
    const chunks = [];
    for await (const c of req) chunks.push(c);
    const url = new URL(req.url, "http://stub");
    const json = (status, body) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(body));
    };

    if (url.pathname === "/search") {
      const hit = places.get(url.searchParams.get("q").toLowerCase());
      return json(200, hit ? [{ lat: String(hit[0]), lon: String(hit[1]), name: url.searchParams.get("q"), display_name: `${url.searchParams.get("q")}, India`, address: { country_code: "in" } }] : []);
    }
    if (url.pathname !== "/v1/messages") return json(404, { error: { type: "not_found_error", message: url.pathname } });

    const body = JSON.parse(Buffer.concat(chunks).toString("utf8"));
    requests.push({ body, headers: req.headers });
    const next = queue.shift() ?? { text: "Stub answer." };
    const reply = typeof next === "function" ? next(body) : next;
    if (reply.status) return json(reply.status, { type: "error", error: { type: "api_error", message: "stub failure" } });

    const usage = { input_tokens: 1000, output_tokens: 200, cache_read_input_tokens: 3000, cache_creation_input_tokens: 0, ...reply.usage };
    const content = reply.tool ? [{ type: "tool_use", id: `toolu_${requests.length}`, name: reply.tool, input: {} }] : [{ type: "text", text: reply.json ? JSON.stringify(reply.json) : reply.text, citations: null }];
    const message = { id: `msg_${requests.length}`, type: "message", role: "assistant", model: body.model, content, stop_reason: reply.stop ?? (reply.tool ? "tool_use" : "end_turn"), stop_sequence: null, usage };
    if (!body.stream) return json(200, message);

    res.writeHead(200, { "content-type": "text/event-stream" });
    const send = (type, data) => res.write(`event: ${type}\ndata: ${JSON.stringify({ type, ...data })}\n\n`);
    send("message_start", { message: { ...message, content: [], stop_reason: null, usage: { ...usage, output_tokens: 1 } } });
    content.forEach((block, index) => {
      send("content_block_start", { index, content_block: block.type === "text" ? { ...block, text: "" } : { ...block, input: {} } });
      if (block.type === "text") for (const part of block.text.match(/.{1,12}/gs) ?? []) send("content_block_delta", { index, delta: { type: "text_delta", text: part } });
      else send("content_block_delta", { index, delta: { type: "input_json_delta", partial_json: "{}" } });
      send("content_block_stop", { index });
    });
    send("message_delta", { delta: { stop_reason: message.stop_reason, stop_sequence: null }, usage: { output_tokens: usage.output_tokens } });
    send("message_stop", {});
    res.end();
  });
  await new Promise((r) => server.listen(0, "127.0.0.1", r));
  return { url: `http://127.0.0.1:${server.address().port}`, requests, queue, places, close: () => new Promise((r) => server.close(r)) };
}
