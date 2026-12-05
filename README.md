# pTransfer

A live-only file handoff relay. One person opens a transfer, the other claims it with a password, and the bytes go straight from the first browser to the second through this server. Nothing is written to disk, and the session ends when the transfer does or when the uploader leaves.

It is the server behind Plutonium's file transfer panel.

## Requirements

- Node.js 22.13 or newer
- Outbound HTTPS to Google's key endpoint, for Firebase token verification
- A Firebase project, unless you run with development auth

## Run it

```bash
npm install
npm start        # http://127.0.0.1:8790
npm run dev      # restart on file changes
npm test         # node --test
```

The server prints its origin and the allowed browser origins at startup. If `FIREBASE_PROJECT_ID` is unset and `DROP_DEV_AUTH` is not `1`, it warns that uploads will be rejected.

```bash
PORT=8790 \
DROP_ORIGINS=https://plutoniumnet.work,http://localhost:5173 \
FIREBASE_PROJECT_ID=your-project \
npm start
```

## Configuration

| Variable | Default | Meaning |
| --- | --- | --- |
| `PORT` | `8790` | Listen port |
| `DROP_ORIGINS` | localhost 5173 and 4173, plutoniumnet.work | Comma separated browser origins allowed to connect |
| `DROP_TRUST_PROXY` | unset | `1` trusts the first `X-Forwarded-For` entry for client IPs |
| `DROP_DRAIN_MS` | `25000` | Grace period for in-flight transfers on shutdown |
| `DROP_VERSION` | `0.1.0` | Version string reported by `/status` and the health page |
| `FIREBASE_PROJECT_ID` | unset | Project whose ID tokens are accepted |
| `DROP_DEV_AUTH` | unset | `1` accepts `dev:<handle>` bearer tokens. Never set in production |

Caps on open sessions live in `src/sessions.js`: two per user and four per IP by default. They can be overridden when the server is created in code, and the HTTP API and the socket share them.

## How a transfer works

1. **Create.** The uploader, signed in with a Firebase ID token, posts to `POST /sessions` with optional file metadata. The answer contains a six character id and an upload token valid for one hour.

   ```json
   { "id": "K7M2QP", "token": "...", "expiresIn": 3600 }
   ```

2. **Set the verifier.** The uploader derives a key from the share password in the browser and sends it with `PUT /sessions/:id/verifier`, authenticated with the upload token. The server keeps a verifier, never the password, and a session that already has one answers `409`.

3. **Share.** The uploader shares the id and the password separately.

4. **Claim.** The downloader posts the key to `POST /sessions/:id/claim`. A correct key returns a download token and the file metadata, which is only revealed at this point:

   ```json
   { "token": "...", "meta": { "name": "clip.mp4", "size": 42112000, "type": "video/mp4" } }
   ```

   A wrong id, a wrong password and a dead session all return the same `404`, and five failed attempts destroy the session.

5. **Transfer.** Both sides open a WebSocket:

   ```
   wss://host/sessions/<id>/ws?role=upload&token=<upload token>
   wss://host/sessions/<id>/ws?role=download&token=<download token>
   ```

   The uploader is told when someone claims the transfer and confirms or denies. After the uploader accepts, the receiver is told it was accepted; when the receiver confirms, it is queued, both sides receive `ready` and the uploader streams chunks. Progress acknowledgements flow back, so a slow receiver slows the sender instead of filling memory.

6. **End.** `done` closes the session. The uploader leaving destroys it immediately. A receiver leaving during an active transfer ends the session; before the transfer starts, it goes back to waiting.

## Socket messages

Control messages are JSON, under 4 KB. Data frames are binary.

| Message | Direction | Meaning |
| --- | --- | --- |
| `hello` | server | Session id, role and current state |
| `meta` | server | File metadata, sent to the downloader after a valid claim |
| `waiting` | server | No receiver yet, or the last one left |
| `claim` | server | Somebody passed the password |
| `awaiting-host` | server | Claim received; waiting for the uploader to accept |
| `joined` | server | Uploader accepted; the receiver can now confirm |
| `awaiting-receiver` | server | Uploader accepted and is waiting for the receiver to confirm |
| `queued` | server | Receiver is queued behind another transfer |
| `confirm`, `deny` | uploader | Accept or refuse the claim |
| `ready` | server | Transfer may start; includes `resumeFrom` |
| `ack` | downloader | Bytes received so far |
| `resume` | downloader | Continue from an offset after a reconnect |
| `done` | uploader | Transfer finished; the server echoes it to both sides |
| `cancel` | either | Abort the session |
| `declined`, `receiver-cancelled`, `error` | server | The claim was refused, the receiver left, or the session failed |

Data frames carry a 14 byte header and up to 256 KB of payload. Larger writes are split, and the receiver reassembles them.

## HTTP surface

| Method | Path | Purpose |
| --- | --- | --- |
| `GET` | `/` | Readable health page |
| `GET` | `/healthz` | JSON liveness probe for a load balancer |
| `GET` | `/status` | Active transfers, queue depth, sessions, throughput |
| `POST` | `/sessions` | Create a transfer; requires a Firebase ID token |
| `PUT` | `/sessions/:id/verifier` | Attach the password verifier |
| `POST` | `/sessions/:id/claim` | Claim with the key, returns a download token |
| WebSocket | `/sessions/:id/ws` | Upload or download stream |

Every response is `Cache-Control: no-store`. Server-sent events are not used; progress is on the socket.

## Lifetimes

| Limit | Value |
| --- | --- |
| Pending session before the verifier is set | 30 seconds |
| Idle session | 30 minutes |
| Absolute session lifetime | 60 minutes |
| Socket reattach window after a drop | 15 seconds |
| Failed password attempts | 5, then the session is destroyed |
| HTTP request body | 8 KB |
| Session id | 6 characters from an alphabet without lookalikes |

A resumed socket continues from the last acknowledged byte, which is what makes a brief network drop survivable. Past the grace window the session is gone, because nothing was stored to come back to.

## Deployment

Run it as a single long-lived Node process behind TLS. The relay keeps state in memory, so two instances do not share sessions; scale by giving each instance its own address rather than behind a round-robin balancer.

Set `DROP_TRUST_PROXY=1` only when a proxy you control sets `X-Forwarded-For`, otherwise rate limiting can be bypassed by a forged header.

On `SIGTERM` or `SIGINT` the server stops accepting new sessions, keeps existing transfers running for `DROP_DRAIN_MS`, then closes.

## Security notes

- Uploader authentication is a Firebase ID token verified against Google's public keys. Downloaders do not need an account, only the id and the password.
- The password is never sent. The browser sends a key derived from it; the server stores a verifier and compares in constant time.
- Sessions are bound to the browser origin list, so a page on another origin cannot open the socket.
- Nothing is written to disk. That is a privacy property and an operational one: a restart loses every in-flight transfer.
- `DROP_DEV_AUTH=1` accepts made-up `dev:` tokens. It exists for local work and must stay off anywhere reachable by other people.

## Tests

```bash
npm test
```

The suite covers frame encoding and decoding, queue ordering, session limits and the end-to-end transfer path, including wrong passwords and a queued second transfer.
