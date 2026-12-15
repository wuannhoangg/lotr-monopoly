# Lobby API (src/net)

Status: implemented; loopback-tested; real-network (two browser) test pending. Written for the menu/lobby UI agent.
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
| `mySeat` | `number \| null` | my seat index 0..3 in the lobby |
| `seats` | `LobbySeat[]` (always 4) | see below |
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
The host is always seat 0 (`kind: "human"`, `ready: true`). Races are unique across seats.

## Actions (`useLobby.getState()` or from the hook)

| action | who | notes |
|---|---|---|
| `createRoom(name): Promise<void>` | anyone | host: status goes `creating` then `lobby`. Failure: `error`. |
| `joinRoom(code, name): Promise<void>` | anyone | normalizes the code. Invalid: `error` set at once (see `forbiddenRoomCodeChars` for the hint). Joining: `joining`, then `lobby`. Timeout after 25 s (Nostr discovery is slower than WebRTC: about 2 to 5 s after the guest opens the room, more when relays fail): `error` "Không tìm thấy phòng". |
| `leaveRoom(): Promise<void>` | anyone | back to `idle`. Host: closes the room for everyone. |
| `setMySeatInfo({ name?, race? })` | anyone in lobby | host: own seat; client: sent to host. Taken race sets `notice`. |
| `setReady(ready)` | client | host is always ready (no-op for host). |
| `hostSetSeat(i, { kind: "open"\|"ai", personality?, difficulty? })` | host | `"human"` is not accepted; a seated human must be kicked first. Refusals go to `notice`. |
| `hostKick(i)` | host | lobby only. The kicked client gets `error`-style "kicked" through `closed`. |
| `hostSetDifficulty(d)` | host | default difficulty for AI seats without their own. |
| `hostStart()` | host | needs 2 to 4 filled seats and all humans ready. Otherwise sets `notice` (e.g. "Cần ít nhất 2 người chơi."). On success `status` becomes `playing` and the game store gets the first state. |
| `dismissNotice()` | anyone | clears `notice`. |
| `clearError()` | anyone | after `closed` / `error`: back to `idle`. |

Status flow: `idle -> creating -> lobby -> playing`. Client: `idle -> joining -> lobby -> playing`.
Ends in `closed` (host left, kicked, room closed, host silent 10 s, host gone 30 s in a game) or `error` (could not join, refused). Both have a Vietnamese `error`.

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

`Transport` (src/net/transport.ts) has one implementation for the real network (`transports/trystero.ts`, Nostr signalling, WebRTC data) and `transports/loopback.ts` (in-memory, tests). Set with `setTransport(t)` (lobbyStore) only in tests.

## Limits

- Host must stay open. No host migration. Clients wait 30 s for the host to return during a game, then the room closes.
- Rooms are not secret: anyone with the code can join while the lobby is open.
- Full state is sent after every action (no delta). Size to be measured by the test script.
