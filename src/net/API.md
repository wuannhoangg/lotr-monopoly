# Lobby API (src/net)

Status: implemented on PeerJS (default) and Trystero (fallback). Loopback-tested (`scripts/net-loopback.ts`); two-browser tested (`_tools/net-e2e.mjs`, `_tools/net-join-bench.mjs`), results in DESIGN-MULTIPLAYER.md section 10b.
Design: `DESIGN-MULTIPLAYER.md`. Do not import host.ts, client.ts or the transports from UI code; use `lobbyStore.ts` only.

## Import

```ts
import {
  useLobby, canIAct, mySeatId, useNetGame,
  normalizeRoomCode, isValidRoomCode, forbiddenRoomCodeChars,
  formatRoomCode, joinHash, parseJoinHash,
} from "../net/lobbyStore";
import type { LobbySeat, LobbyStatus, LobbyView } from "../net/lobbyStore";
```

## State: `useLobby` (zustand, `useLobby((s) => s.field)`)

| field | type | meaning |
|---|---|---|
| `status` | `"idle" \| "creating" \| "joining" \| "lobby" \| "playing" \| "closed" \| "error"` | screen state |
| `role` | `"host" \| "client" \| null` | my role |
| `roomCode` | `string \| null` | 5 chars, e.g. `"K7QX2"`. Show with `formatRoomCode` ("K7Q-X2") |
| `error` | `string \| null` | fatal message (status `error` or `closed`), Vietnamese |
| `notice` | `string \| null` | transient message (refused action, player left). Show it, then call `dismissNotice()` |
| `mySeat` | `number \| null` | my seat index 0..5 in the lobby (max `MAX_PLAYERS` = 6) |
| `seats` | `LobbySeat[]` (always 6) | see below |
| `settings` | `{ difficulty: 0\|1\|2; seed? }` | default AI difficulty (`seed` is never sent to clients) |
| `hostName` | `string` | |
| `gameSeats` | `number[]` | player id (game index) -> seat index. Filled when the game starts |
| `ping` | `number \| undefined` | not implemented yet (always undefined) |

`LobbySeat`:
```ts
{ kind: "human" | "ai" | "open"; name: string; race: number /*0..4*/;
  personality?: "warrior"|"merchant"|"mage"|"turtle"; difficulty?: 0|1|2;
  ready: boolean; connected: boolean; peerId?: string /* host only */ }
```
The host is always seat 0 (`kind: "human"`, `ready: true`). Races are unique while fewer than all 5 races are taken; with 6 filled seats a duplicate is allowed (one of the 5 races is repeated). Teams: 4 players = 2 đấu 2, 6 players = 3 đấu 3 (`teamModeSupported`/`teamModeLabel` from `src/game/teams.ts`); any other count turns the teams rule off for that match and sets `notice`.

## Actions (`useLobby.getState()` or from the hook)

| action | who | notes |
|---|---|---|
| `createRoom(name): Promise<void>` | anyone | host: status goes `creating` then `lobby`. Failure: `error`. |
| `joinRoom(code, name): Promise<void>` | anyone | normalizes the code. Invalid: `error` set at once (see `forbiddenRoomCodeChars` for the hint). Joining: `joining` (shows Hủy), then `lobby` only after the host's welcome. No host for the code: `error` "Không tìm thấy phòng" within seconds. Still not seated after 12 s: `error` "Không vào được phòng …" (the join screen offers Thử lại with the same code). |
| `leaveRoom(): Promise<void>` | anyone | back to `idle` at once (seats emptied before the room closes, so a screen still on the room draws nothing from them). Host: closes the room for everyone. The lobby screen returns nothing unless the status is `lobby` or `playing`. |
| `cancelJoin(): void` | guest | aborts a join in progress (the Hủy button). Back to `idle`, no error. |
| `createRoom` | host | tries up to 5 codes when the broker says the code is taken. |
| `currentTransportRoom(): TransportRoom \| null` | anyone | the live transport room (host or guest). `room.peer` is the raw PeerJS `Peer` on PeerJS (for voice calls later). |
| `savedRoomHint()` / `resumeSavedHost()` | menu | after a reload: a saved host room is re-opened (same code, seats and game); a saved guest seat is rejoined with its token (the join screen fills the code). See DESIGN-MULTIPLAYER.md 10b. |
| `setMySeatInfo({ name?, race? })` | anyone in lobby | host: own seat; client: sent to host. Taken race sets `notice`. |
| `setReady(ready)` | client | host is always ready (no-op for host). |
| `hostSetSeat(i, { kind: "open"\|"ai", personality?, difficulty? })` | host | `"human"` is not accepted; a seated human must be kicked first. Refusals go to `notice`. |
| `hostKick(i)` | host | lobby only. The kicked client gets `error`-style "kicked" through `closed`. |
| `hostSetDifficulty(d)` | host | default difficulty for AI seats without their own. |
| `hostStart()` | host | needs 2 to 6 filled seats and all humans ready. Otherwise sets `notice` (e.g. "Cần ít nhất 2 người chơi."). On success `status` becomes `playing` and the game store gets the first state. If `rules.teams` is on and the filled count is not 4 or 6, teams are disabled for the match and a `notice` says so. |
| `dismissNotice()` | anyone | clears `notice`. |
| `clearError()` | anyone | after `closed` / `error`: back to `idle`. |

Status flow: `idle -> creating -> lobby -> playing`. Client: `idle -> joining -> lobby -> playing`.
Ends in `closed` (host left, kicked, room closed, host silent 10 s, host not back within 15 s) or `error` (could not join, refused). Both have a Vietnamese `error`.

## Helpers

- `normalizeRoomCode(input): string`: uppercase; removes spaces and dashes. Other characters are kept.
- `isValidRoomCode(code): boolean`: exactly 5 chars from `ABCDEFGHJKMNPQRSTUVWXYZ23456789`.
- `forbiddenRoomCodeChars(input): string[]`: characters that can never appear in a code (`0 O 1 I L` and others). Use for the inline hint.
- `formatRoomCode("K7QX2") === "K7Q-X2"`.
- `joinHash(code) === "#join=K7QX2"`; `parseJoinHash(location.hash): string | null` reads an invite link (for `#join=CODE` on load).
- `mySeatId(): number | null`: my player id in the running game (`null` if I am not seated in a game).
- `canIAct(): boolean`: true for local games; in network games only when I am the actor (`actorOf`) and not an AI.
- `useNetGame(): { mode: "local"|"host"|"client"; myPlayerId: number|null; canAct: boolean }`: reactive version for HUD gating. Disable buttons when `canAct` is false.

## Game store changes (src/store.ts, for HUD/UI owners)

- `mode: "local" | "host" | "client"`. In network modes there is no autosave, no local AI, and `newGame`/`continueGame` do nothing.
- `dispatch(action)` in network mode forwards the action to the host (or applies it on the host). The UI does not need to change call sites, but should gate buttons with `canAct` so a refused action is not sent.
- `applyRemote` is named `netApply(game)` in the store.

## Transport

`Transport.join(roomId, role)` (src/net/transport.ts; role `"host"` or `"guest"`). Implementations: `transports/peerjs.ts` (default, PeerJS broker + WebRTC, star topology), `transports/trystero.ts` (fallback: `?net=trystero` or localStorage `mm.net`), `transports/loopback.ts` (in-memory, tests). Errors: `RoomIdTakenError` (host: code taken), `RoomNotFoundError` (guest: no host). Set with `setTransport(t)` (lobbyStore) only in tests. ICE servers: `src/net/ice.ts`.

## Limits

- No host migration. A host that closes its tab ends the room. A host that reloads its tab gets the room back (same tab only, from sessionStorage). Clients wait 15 s for the host to return, then the room closes.
- Seats: the table always has 6 seats (indices 0..5, `SEAT_COUNT = MAX_PLAYERS` in `src/game/limits.ts`); a 7th join is refused (`NET_TEXT.full`). A lost link (lobby or game) keeps the seat 30 s (grace). A seated peer silent for max(12 s, 4 ping intervals) counts as lost. In a game the seat then becomes an AI.
- A saved host room from before the 6-seat change (4 seats) is discarded silently: `loadHostSnapshot` returns `undefined`, so the tab opens as if no room was saved.
- A token holder can take over a seat still marked connected (the tab reloaded before the old link was noticed).
- Seat tokens live in sessionStorage: a new tab cannot take over a seat.
- Rooms are not secret: anyone with the code can join while the lobby is open.
- Full state is sent after every action (no delta). Size to be measured by the test script.

## Text chat (`protocol.ts` chat block, `host.ts`, `client.ts`, `ui/ChatPanel.tsx`, `ui/NetDock.tsx`)

- State (`useLobby`): `chat: ChatMessage[]` (oldest first, at most 100), `chatUnread: number`. Actions: `sendChat(text): boolean`, `markChatRead()`. Both are reset when the room is left or closed. `sendChat` returns false when the line was not sent (this tab is not welcomed by the host yet, or the link is gone): the box keeps the text and shows "Chưa kết nối xong, thử lại sau giây lát." for 3 s.
- `ChatMessage` (exported from lobbyStore): `{ id, seat: number | null, name, text, ts /* host clock, ms */, kind: "chat" | "system" }`. System lines have `seat: null` and are shown in italics.
- Wire: client to host `{t:"chat", text}`. Host to every seated tab `{t:"chatMsg", msg}`, the sender's own tab included (the echo). Host to a guest after `welcome` (join or reclaim) `{t:"chatHistory", msgs}`, which replaces what the guest has. Private notices (too long, too fast) are `chatMsg` to the sender only and are not kept.
- Host validation (`cleanChatText`): tabs and line breaks become spaces, control, zero-width and bidi-override characters are removed, whitespace collapses, the result is trimmed. Empty is ignored silently. Over 300 characters is refused with "Tin nhắn quá dài (tối đa 300 ký tự)." One line per 700 ms per seat and 20 per minute per seat; the excess gets "Bạn nhắn quá nhanh" (private). Raw input over 2000 characters is not parsed.
- System lines from the host: a player joined, left (lobby or game), was kicked, an AI took the seat, and the host came back after a reload.
- The host keeps the last 100 lines and saves them with the room snapshot (sessionStorage, `chat` and `chatSeq`), so a host reload keeps the history.
- Unread: a line from another seat (or a system line) counts while the chat is not on screen. Own lines and the history after a join or reload do not count.
- Keys typed in the chat input stop at the input (`stopPropagation`), so the game hotkeys (F, H, M, C, Esc), the tutorial arrows and the lobby Esc do not see them. The window-level handlers (App hotkeys, Tutorial, BattleReport, lobby Esc) also ignore keys whose target is an input, textarea, select or contenteditable (`isTypingTarget` in `ui/keyGuard.ts`).
- UI: `<NetDock variant="lobby">` puts the chat box and the voice section side by side at the foot of the lobby (one column on screens under 900 px). `<NetDock variant="game">` is one panel bottom-left with two tabs, "Trò chuyện" (unread badge) and "Voice" (people in voice, and a dot while anyone talks; both stay visible on the tab that is not open). Collapsed it is two round buttons (chat with the unread badge, voice with the count and a pulsing ring while someone talks), and a bubble for 4 s when a new line arrives while collapsed. On phones the panel is a sheet above the action bar (at most 40 vh). Open/closed and the tab are kept in localStorage `mm.netDock` (`ui/netDockStore.ts`, read and written in try/catch); with nothing saved the panel opens on Voice on desktop and starts collapsed on phones. Quick lines: "Nhanh lên!", "Hay lắm!", "Cho mình mua với", "Xin chào", "GG".

## Voice chat (`voice.ts`, `voiceRoster.ts`, `voiceStore.ts`)

PeerJS rooms only: the voice calls use the room's raw `Peer` (`room.peer`). On `?net=trystero` the controls are disabled and say why. Design, limits and the test results: DESIGN-MULTIPLAYER.md, section 10c. Roster cap is `MAX_PLAYERS` = 6; voice uses a full mesh for up to 6 seats (15 calls, 5 per peer).

State: `useVoice` (zustand, `src/net/voiceStore.ts`), read by `ui/VoicePanel.tsx` and by the speaking rings (`Hud.tsx`, `menu/Lobby.tsx`).

UI (`ui/VoicePanel.tsx`, inside the chat/voice dock of `ui/NetDock.tsx`): one panel, always on screen in the lobby and on the Voice tab in the game. Before the first join the one-time note (the direct-connection warning) stays on top until it is acknowledged ("Đã hiểu, vào voice" or "Chỉ nghe"). Then: the join button ("Vào voice" / "Rời voice"), the microphone, deafen and push-to-talk switches, and one row per human seat: a coloured name, a dot that lights while the seat talks, and for others a volume slider and a mute-for-me button. Seats not in voice show greyed with "chưa vào voice". Trystero disables the join button and says why. Buttons keep their labels for the browser tests (`.voice-cluster`, `.voice-btn`, `.voice-note`, `.voice-msg`).

| field | type | meaning |
|---|---|---|
| `available` | `boolean` | the room has a PeerJS peer (false on Trystero or outside a room) |
| `joined` / `joining` | `boolean` | in voice / a join is in progress |
| `listenOnly` / `micOn` / `micOpen` | `boolean` | no microphone (silent track) / mute switch / the mic is sending now |
| `micSpeaking` / `deafened` / `pushToTalk` / `pttHeld` | `boolean` | own level above threshold / incoming muted / V push-to-talk / V held |
| `error` / `notice` | `string \| null` | Vietnamese message (refused mic, autoplay blocked) |
| `noteSeen` | `boolean` | the one-time note about direct connections was acknowledged |
| `mySeat` / `inVoice` | `number \| null` / `number[]` | my seat, seats that joined voice (from the roster) |
| `speakingSeats` | `number[]` | seats talking now (written only on change) |
| `perPeer` | `Record<seat, { speaking, connected, volume, muted }>` | per seat; `volume` 0..1 and `muted` are the local player's choices |

Actions (`src/net/voice.ts`; the UI calls these, nothing else):

| action | notes |
|---|---|
| `joinVoice({ listenOnly? })` | without `listenOnly` asks for the microphone now: call it from a click. With `listenOnly` no microphone is touched. |
| `leaveVoice({ forget? })` | closes calls, stops tracks, removes audio. `forget` drops the rejoin-after-reload wish. |
| `toggleMic()` | mute switch. In listen-only mode the first call asks for the microphone. |
| `setDeafened(b)`, `setPushToTalk(b)` | deafen mutes all incoming audio on this device. Push-to-talk opens the mic only while V is held (ignored while typing). |
| `setPeerVolume(seat, 0..1)`, `setPeerMuted(seat, b)` | playback choices per seat |
| `dismissVoiceNote()`, `clearVoiceNotice()` | UI housekeeping |

The engine starts when `voice.ts` is first imported (intervals, lobby subscription, key handlers). Wire messages (`VoiceWire` in `voiceRoster.ts`, not in `protocol.ts`; `host.ts` and `client.ts` ignore them): `voiceRoster {seats: [{seat, peerId, voice}]}` (host to guests) and `voice {on}` (guest to host). DEV builds expose `window.__mmVoice` for the browser test.

## App switching (`lifecycle.ts`, DESIGN-MULTIPLAYER.md 10e)

- `startBrowserLifecycle({onHidden, onUnload, onResume, onOnline, onOffline})` (lifecycle.ts): one resume per return (events within 300 ms merged), one hidden per hide. Called once from `lobbyStore.ts`, which calls `host.onAway(closing?)`, `host.onResume()`, `client.onAway()`, `client.onResume()`, `client.retryNow()`.
- `hostPhase(now, {lastHeardAt, awaySince}, limits)` (guest): `ok | away | lost | closed`. `away` is the calm notice with a countdown (`HOST_AWAY_NOTICE_MS`), `lost` the banner with Thử lại / Rời phòng, `closed` after `hostBackMs` (or `hostUnloadMaxMs` when the host said it is closing).
- `seatHoldMs`, `peerLost`, `awayPhase` (host): a guest that said `guestAway` keeps its seat for `guestAwayMaxMs`.
- `RetryClock` and `backoffMs`: retries are due on timestamps, so a throttled timer only runs late.
- `setScreenWake(want)`: Screen Wake Lock on touch devices while a room is open; feature-detected.
- Messages: host to guests `hostAway{closing}`, `hostBack`; guests to host `guestAway`, `guestBack`.
- Store: `useLobby().link` = `{phase: "ok" | "away" | "lost" | "back" | "reconnecting", until}` (guest and host), `awaySeats` (host only: `{seat, phase: "away" | "lost"}`).
- DEV only: `__mmNet.dev.mute(on)` (browser tests): no peer traffic in or out and no host pings while muted. `setDevMute` is a no-op outside DEV.
- Limits and what is not covered: a frozen iOS tab cannot send anything, so only the silence rules and the return path help; no host migration.
