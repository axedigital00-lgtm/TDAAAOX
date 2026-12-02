// Conversion des messages internes (format OpenAI) vers Claude : système à part, outils appariés.
import { test } from "node:test";
import assert from "node:assert/strict";
import { versClaude } from "@/lib/ia/claude";

test("versClaude", () => {
  const r = versClaude([
    { role: "system", content: "Tu es Stella." },
    { role: "user", content: [{ type: "text", text: "Et ça ?" }, { type: "image_url", image_url: { url: "data:image/png;base64,AAA" } }] },
    { role: "assistant", content: "", tool_calls: [{ id: "t1", function: { name: "stock", arguments: '{"id":3}' } }] },
    { role: "tool", tool_call_id: "t1", content: "5" },
  ]);
  assert.equal(r.system, "Tu es Stella.");
  assert.deepEqual(r.messages.map((m) => m.role), ["user", "assistant", "user"]);
  assert.deepEqual((r.messages[0].content as { type: string }[]).map((b) => b.type), ["text", "image"]);
  assert.deepEqual(r.messages[1].content, [{ type: "tool_use", id: "t1", name: "stock", input: { id: 3 } }]);
  assert.deepEqual(r.messages[2].content, [{ type: "tool_result", tool_use_id: "t1", content: "5" }]);
  assert.equal(versClaude([{ role: "assistant", content: "Salut" }]).messages[0].role, "user"); // le 1er message doit venir de l'utilisateur
});
