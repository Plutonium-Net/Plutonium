# Plutonium VCAPI

A small Node.js WebSocket server for 1-on-1 Plutonium voice calls. It handles call setup and WebRTC signaling only. Audio goes directly between the two browsers (or through a TURN relay when one is configured), so this server never stores or carries call audio.

## Requirements

- Node.js 20 or newer.
- A TLS reverse proxy or load balancer for production. Browsers need `https://` and `wss://` to use the microphone.
- A certificate for the public hostname. Caddy and Nginx can both proxy WebSocket upgrades.

## Run

```bash
npm install
cp .env.example .env
npm start
```

The server listens on `PORT` (default `8080`, host `0.0.0.0`).

| Check | URL |
| --- | --- |
| Health (used by the client's best-server picker) | `GET https://<host>/health` |
| Signaling socket | `wss://<host>/ws` |

Health returns JSON such as:

```json
{
  "ok": true,
  "service": "plutonium-vcapi",
  "version": "1.0.0",
  "region": "us-east-1",
  "activeCalls": 0,
  "sockets": 0,
  "uptime": 12,
  "time": 1780000000000
}
```

## Environment

| Name | Purpose |
| --- | --- |
| `PORT` | HTTP/WebSocket port, default `8080` |
| `HOST` | Bind address, default `0.0.0.0` |
| `FIREBASE_PROJECT_ID` | Firebase project ID, default `plutonium-network` |
| `REGION` | Optional label shown by `/health` and in the client |
| `STUN_URLS` | Comma separated STUN URLs |
| `TURN_URLS` | Comma separated TURN URLs; optional |
| `TURN_SECRET` | Shared secret for time-limited TURN credentials (coturn `use-auth-secret`) |
| `TURN_USERNAME` / `TURN_CREDENTIAL` | Static TURN credentials; use only if you do not use `TURN_SECRET` |
| `VC_DEV_AUTH` | Set to `1` only for local testing; accepts `dev:<uid>` tokens |

## Reverse proxy example

Caddy:

```caddy
vc-us-east-1.plutoniumnet.work {
  reverse_proxy 127.0.0.1:8080
}
```

Nginx needs the usual `proxy_http_version 1.1`, `proxy_set_header Upgrade $http_upgrade`, `proxy_set_header Connection "upgrade"` lines on `/ws`.

## Signaling protocol

Every socket starts with `{"type":"auth","token":"<Firebase ID token>"}`. The server replies with `ready`, which includes `iceServers`. The caller then sends `open`, sends the encrypted pChat call invite from the client, and waits. The guest sends `join`. Both sides receive `peer-joined`; the caller sends an `offer`, the guest answers, and both exchange `ice` candidates. `hangup` or a socket close sends `peer-left` to the other side.

Calls live in memory only. They expire after four hours, or sooner when either side hangs up. Only the two UIDs attached to a call can signal in it.

## Local test

```bash
VC_DEV_AUTH=1 PORT=8080 npm start
```

Do not leave `VC_DEV_AUTH=1` on a public deployment.
