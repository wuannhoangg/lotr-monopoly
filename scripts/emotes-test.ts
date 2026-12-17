import assert from "node:assert/strict";
import { canEmitEmote, EMOTE_COOLDOWN_MS, EMOTE_SHOW_MS, EMOTES, isEmoteId, visibleEmotes, type ActiveEmote } from "../src/net/emotes";
import { encode, parseClientMsg, parseHostMsg } from "../src/net/protocol";

assert.equal(EMOTES.length, 12);
assert.ok(isEmoteId("gg"));
assert.ok(!isEmoteId("free-text"));
assert.ok(!isEmoteId(12));
assert.deepEqual(parseClientMsg(encode({ v: 1, t: "emote", id: "gg" })), { v: 1, t: "emote", id: "gg" });
assert.deepEqual(parseHostMsg(encode({ v: 1, t: "emote", seat: 2, id: "gg" })), { v: 1, t: "emote", seat: 2, id: "gg" });
assert.equal(parseClientMsg(JSON.stringify({ v: 1, t: "emote", id: "not-an-emote" })), null);
assert.equal(parseHostMsg(JSON.stringify({ v: 1, t: "emote", seat: 9, id: "gg" })), null);
assert.equal(canEmitEmote(undefined, 1000), true);
assert.equal(canEmitEmote(1000, 1000 + EMOTE_COOLDOWN_MS - 1), false);
assert.equal(canEmitEmote(1000, 1000 + EMOTE_COOLDOWN_MS), true);

const items: ActiveEmote[] = [
  { seat: 0, id: "gg", at: 1000, key: "old" },
  { seat: 1, id: "laugh", at: 1000 + EMOTE_SHOW_MS, key: "expired" },
];
assert.deepEqual(visibleEmotes(items, 1000 + EMOTE_SHOW_MS - 1).map((item) => item.key), ["old", "expired"]);
assert.deepEqual(visibleEmotes(items, 1000 + EMOTE_SHOW_MS).map((item) => item.key), ["expired"]);
assert.deepEqual(visibleEmotes(items, 1000 + EMOTE_SHOW_MS * 2).map((item) => item.key), []);
console.log("ok   emotes pure checks");
