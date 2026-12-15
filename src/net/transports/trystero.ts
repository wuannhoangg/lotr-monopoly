// Primary transport: Trystero with the Nostr strategy (WebRTC data channels; public Nostr relays only do signalling).
// Verified API (trystero 0.27.0): joinRoom({appId}, roomId) -> room; room.makeAction(ns) -> {send, onMessage};
// room.onPeerJoin / onPeerLeave / onError / leave; room.getSelf() -> {peerId}.
// Optional TURN from build-time env (public in the bundle; see DESIGN-MULTIPLAYER.md section 12).
import { joinRoom } from "trystero";
import type { Transport, TransportRoom, Unsub } from "../transport";

export const TRYSTERO_APP_ID = "middle-earth-monopoly-v1";
const ACTION_NAME = "mm1";

/**
 * Nostr relays measured fastest to connect from the dev machine (probe + spike, see DESIGN-MULTIPLAYER.md).
 * Pinning them avoids the ~25 default relays, many of which are slow or dead.
 */
export const PINNED_RELAY_URLS = [
  "wss://fanfares.nostr1.com",
  "wss://bucket.coracle.social",
  "wss://nostr-01.yakihonne.com",
  "wss://no.str.cr",
];
export const PINNED_RELAY_REDUNDANCY = 3;

/** TURN servers from VITE_TURN_URLS (comma separated), with VITE_TURN_USER / VITE_TURN_CRED. Empty = none. */
export function turnFromEnv(): { urls: string[]; username?: string; credential?: string }[] | undefined {
  const env = import.meta.env as Record<string, string | undefined>;
  const urls = (env.VITE_TURN_URLS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (urls.length === 0) return undefined;
  return [{ urls, username: env.VITE_TURN_USER || undefined, credential: env.VITE_TURN_CRED || undefined }];
}

export function createTrysteroTransport(
  opts: { turnConfig?: { urls: string | string[]; username?: string; credential?: string }[] } = {},
): Transport {
  return {
    name: "trystero",
    async join(roomId: string): Promise<TransportRoom> {
      const room = joinRoom(
        {
          appId: TRYSTERO_APP_ID,
          relayConfig: { urls: PINNED_RELAY_URLS, redundancy: PINNED_RELAY_REDUNDANCY },
          turnConfig: opts.turnConfig ?? turnFromEnv(),
        },
        roomId,
      );
      const action = room.makeAction<string>(ACTION_NAME);
      await room.ready;
      const self = await room.getSelf();
      const selfId = self.peerId;
      const errorHandlers = new Set<(m: string) => void>();
      room.onError((e) => errorHandlers.forEach((h) => h(e.message)));
      return {
        selfId,
        send(to, data) {
          // trystero's send is async; a failure (peer gone) must not break the caller
          action.send(data, to === null ? undefined : { target: to }).catch(() => {});
        },
        onMessage(h): Unsub {
          return action.onMessage((data, ctx) => {
            if (typeof data === "string") h(ctx.peerId, data);
          });
        },
        onPeerJoin(h): Unsub {
          return room.onPeerJoin((c) => h(c.peerId), { replay: true });
        },
        onPeerLeave(h): Unsub {
          return room.onPeerLeave((c) => h(c.peerId));
        },
        onError(h): Unsub {
          errorHandlers.add(h);
          return () => errorHandlers.delete(h);
        },
        async leave() {
          await room.leave();
        },
      };
    },
  };
}
