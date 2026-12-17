# Plutonium VCAPI

A small Node.js WebSocket server for 1-on-1 Plutonium voice calls. It handles call setup and relays call audio through the server. Both callers connect to this server over WSS; audio never goes directly between browsers.

The server forwards 16 kHz mono 16-bit PCM frames. The client sends 20 ms frames (320 samples, 640 bytes) as binary WebSocket messages. The server relays each frame to the other person in the call. The server keeps calls in memory and does not store audio.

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
| Signaling and audio socket | `wss://<host>/ws` |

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
| `VC_DEV_AUTH` | Set to `1` only for local testing; accepts `dev:<uid>` tokens |

## Reverse proxy example

Caddy:

```caddy
vc-us-east-1.plutoniumnet.work {
  reverse_proxy 127.0.0.1:8080
}
```

Nginx needs the usual `proxy_http_version 1.1`, `proxy_set_header Upgrade $http_upgrade`, `proxy_set_header Connection "upgrade"` lines on `/ws`.

## Signaling and audio protocol

Every socket starts with `{"type":"auth","token":"<Firebase ID token>"}`. The server replies with `ready`. The caller then sends `open`, sends the encrypted pChat call invite from the client, and waits. The guest sends `join`. Both sides receive `peer-joined`; audio frames can now flow through the server.

Text messages are JSON signaling messages. Binary messages are audio frames. The server relays a binary frame only from a socket in an active call, and only to the other socket in that call.

- Audio format: 16 kHz, mono, signed 16-bit little-endian PCM.
- Frame size: 20 ms, 320 samples, 640 bytes.
- Direction: each caller sends audio to the server, and the server forwards it to the other caller.
- `hangup` or a socket close sends `peer-left` to the other side.

Calls live in memory only. They expire after four hours, or sooner when either side hangs up. Only the two UIDs attached to a call can signal in it or send audio to it.

## Local test

```bash
VC_DEV_AUTH=1 PORT=8080 npm start
```

Do not leave `VC_DEV_AUTH=1` on a public deployment.
