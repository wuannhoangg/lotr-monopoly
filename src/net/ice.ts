// ICE (STUN and TURN) settings shared by the WebRTC transports (PeerJS and Trystero).
// Why TURN: STUN alone only works when both peers can reach each other directly. On mobile networks (4G/CGNAT),
// symmetric NAT or a Wi-Fi that blocks UDP, the data channel only opens through a TURN relay.
// PeerJS 1.5.5 ships a public TURN relay in its default config (DEFAULT_CONFIG in node_modules/peerjs/dist/bundler.cjs).
// Passing our own `config.iceServers` replaces that default, so the same public relay is listed again here to keep
// the relay path. Public relays have no SLA; for a private relay set VITE_TURN_URLS (+ VITE_TURN_USERNAME /
// VITE_TURN_CREDENTIAL) at build time (the values end up public in the bundle). No secret keys are stored here.

/** Free public STUN servers. Enough for most home networks; symmetric NAT needs TURN. */
export const STUN_URLS = ["stun:stun.l.google.com:19302", "stun:stun1.l.google.com:19302"];

/**
 * The public TURN relay that PeerJS 1.5.5 uses by default (DEFAULT_CONFIG in node_modules/peerjs/dist/bundler.cjs:
 * urls "turn:eu-0.turn.peerjs.com:3478", "turn:us-0.turn.peerjs.com:3478", username "peerjs", credential "peerjsp").
 * Free and public: no SLA, can be slow or rate-limited, but it is the library's own relay and better than no relay.
 * QA note (2026-12-16): these peerjs.com hostnames did NOT resolve from the test machine (DNS ENOTFOUND), so no
 * relay candidate appeared here. They are kept as the library's default; for a relay that actually works, set
 * VITE_TURN_URLS (self-hosted coturn) — see turnFromEnv below.
 */
export const PEERJS_PUBLIC_TURN = {
  urls: ["turn:eu-0.turn.peerjs.com:3478", "turn:us-0.turn.peerjs.com:3478"],
  username: "peerjs",
  credential: "peerjsp",
} as const;

/**
 * TURN servers from VITE_TURN_URLS (comma separated), with VITE_TURN_USERNAME / VITE_TURN_CREDENTIAL
 * (VITE_TURN_USER / VITE_TURN_CRED are also accepted for older .env files). Empty = none.
 */
export function turnFromEnv(): { urls: string[]; username?: string; credential?: string }[] | undefined {
  const env = (import.meta as { env?: Record<string, string | undefined> }).env ?? {};
  const urls = (env.VITE_TURN_URLS ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
  if (urls.length === 0) return undefined;
  return [
    {
      urls,
      username: env.VITE_TURN_USERNAME || env.VITE_TURN_USER || undefined,
      credential: env.VITE_TURN_CREDENTIAL || env.VITE_TURN_CRED || undefined,
    },
  ];
}

/**
 * All TURN servers for both transports: the public PeerJS relay first, then any self-hosted TURN from the env.
 * Returned in the shape Trystero's turnConfig and RTCPeerConnection both accept.
 */
export function turnServers(): { urls: string[]; username?: string; credential?: string }[] {
  const out: { urls: string[]; username?: string; credential?: string }[] = [
    { urls: [...PEERJS_PUBLIC_TURN.urls], username: PEERJS_PUBLIC_TURN.username, credential: PEERJS_PUBLIC_TURN.credential },
  ];
  const env = turnFromEnv();
  if (env) out.push(...env);
  return out;
}

/** The RTCPeerConnection ice servers: STUN first, then TURN (public PeerJS relay, then env TURN when configured). */
export function iceServers(): RTCIceServer[] {
  return [{ urls: [...STUN_URLS] }, ...turnServers()];
}
