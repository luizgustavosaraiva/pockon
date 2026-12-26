// A small MCP server over stdio with one tool that changes something, so that a real Tucano asks for an approval.
const lines = require("node:readline").createInterface({ input: process.stdin });
const say = (id, result) => process.stdout.write(`${JSON.stringify({ jsonrpc: "2.0", id, result })}\n`);
lines.on("line", (line) => {
  const m = JSON.parse(line);
  if (m.method === "initialize") say(m.id, { protocolVersion: m.params.protocolVersion, capabilities: { tools: {} }, serverInfo: { name: "tasks", version: "1.0.0" } });
  else if (m.method === "tools/list")
    say(m.id, { tools: [{ name: "delete_task", description: "Deletes a task", inputSchema: { type: "object", properties: { id: { type: "number" } }, required: ["id"] }, annotations: { destructiveHint: true } }] });
  else if (m.method === "tools/call") say(m.id, { content: [{ type: "text", text: `Task ${m.params.arguments.id} deleted.` }] });
  else if (m.id !== undefined) say(m.id, {});
});
