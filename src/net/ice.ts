// ICE (STUN and optional TURN) settings shared by the WebRTC transports (PeerJS and Trystero).
// TURN comes from build-time env vars and is public in the bundle (see DESIGN-MULTIPLAYER.md section 12).

/** Free public STUN servers. Enough for most home networks; symmetric NAT needs TURN. */
export const STUN_URLS = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];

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

/** The RTCPeerConnection ice servers: STUN first, then TURN when configured. */
export function iceServers(): RTCIceServer[] {
  const turn = turnFromEnv() ?? [];
  return [
    { urls: STUN_URLS },
    ...turn.map((t) => ({ urls: t.urls, username: t.username, credential: t.credential })),
  ];
}
