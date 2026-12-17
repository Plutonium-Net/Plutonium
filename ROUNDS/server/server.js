"use strict";

// ROUNDS game server: static files, WebSocket transport and a small Photon
// protocol 1.8 server. No dependencies.
//
//   node node-server/server.js        -> http://127.0.0.1:8124/rounds.html
//   PORT=3000 node node-server/server.js
//
// The page sends every Photon socket to ws(s)://<page host>/photon.
// This server answers the Photon operations the game uses: authenticate,
// join lobby, create room, join room, raise event, set properties, leave.
// It relays events between players in a room, so the game state stays on the
// clients. It does not use Photon Cloud or cloudflared.

const http = require("http");
const https = require("https");
const fs = require("fs");
const path = require("path");
const crypto = require("crypto");
const {
  MSG,
  readMessage,
  buildOperationResponse,
  buildInternalOperationResponse,
  buildInitResponse,
  buildEvent
} = require("./protocol18");
const { landingPage } = require("./landing");

// The page sits either next to this folder or in ../client.
const ROOT = (() => {
  const up = path.join(__dirname, "..");
  if (fs.existsSync(path.join(up, "rounds.html"))) return up;
  const client = path.join(up, "client");
  if (fs.existsSync(path.join(client, "rounds.html"))) return client;
  return up;
})();
const PORT = Number(process.env.PORT) > 0 ? Number(process.env.PORT) : 8124;
// Local use stays on 127.0.0.1. A rented server sets HOST=0.0.0.0 so the
// internet can reach it. Render does not set HOST, so it gets 0.0.0.0 here.
const HOST = process.env.HOST || (process.env.RENDER ? "0.0.0.0" : "127.0.0.1");
const WS_PATH = "/photon";

// A region server names itself and reports its rooms to the orchestrator.
// One region needs neither variable, and nothing changes.
const REGION = String(process.env.REGION || "").trim().toUpperCase();
const ORCHESTRATOR = String(process.env.ORCHESTRATOR || "").trim().replace(/\/+$/, "");
const REPORT_KEY = String(process.env.REPORT_KEY || "rounds-report-2026");
const WS_GUID = "258EAFA5-E914-47DA-95CA-C5AB0DC85B11";

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".wasm": "application/wasm",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".css": "text/css; charset=utf-8",
  ".ico": "image/x-icon",
  ".txt": "text/plain; charset=utf-8",
  ".woff2": "font/woff2",
  ".woff": "font/woff"
};

// Photon operation codes (client to server).
const OP = {
  GET_REGIONS: 220,
  JOIN_LOBBY: 229,
  LEAVE_LOBBY: 228,
  CREATE_ROOM: 227,
  JOIN_ROOM: 226,
  JOIN_RANDOM_ROOM: 225,
  // The game uses this one to join a room with the short code it shows.
  JOIN_BY_CODE: 217,
  AUTHENTICATE: 230,
  AUTHENTICATE_ONCE: 231,
  LEAVE: 254,
  RAISE_EVENT: 253,
  SET_PROPERTIES: 252,
  GET_PROPERTIES: 251,
  CHANGE_GROUPS: 248
};

// Photon event codes (server to client).
const EV = {
  GAME_LIST: 230,
  GAME_LIST_UPDATE: 229,
  JOIN: 255,
  LEAVE: 254,
  PROPERTIES_CHANGED: 253
};

// Parameter codes.
const P = {
  ADDRESS: 230,
  REGION: 210,
  GAME_ID: 255,
  ACTOR_NR: 254,
  TARGET_ACTOR: 253,
  ACTOR_LIST: 252,
  PROPERTIES: 251,
  PLAYER_PROPERTIES: 249,
  GAME_PROPERTIES: 248,
  CACHE: 247,
  RECEIVER_GROUP: 246,
  DATA: 245,
  CODE: 244,
  BROADCAST: 250,
  SECRET: 221,
  APP_VERSION: 220,
  APP_ID: 224,
  USER_ID: 225,
  MASTER_CLIENT_ID: 203,
  MASTER_CLIENT_KEY: 248,
  ROOM_FLAGS: 191
};

// ---- small static server ----

function sendText(res, status, body) {
  res.writeHead(status, {
    "Content-Type": "text/plain; charset=utf-8",
    "Content-Length": Buffer.byteLength(body)
  });
  res.end(body);
}

function serveStatic(req, res) {
  let pathname;
  try {
    pathname = decodeURIComponent(new URL(req.url, "http://localhost").pathname);
  } catch {
    return sendText(res, 400, "Bad request");
  }

  // The root is the server page. The game page keeps its own address.
  if (pathname === "/") {
    const body = landingPage();
    res.writeHead(200, {
      "Content-Type": "text/html; charset=utf-8",
      "Content-Length": Buffer.byteLength(body),
      "Cache-Control": "no-store"
    });
    res.end(body);
    return;
  }

  if (pathname === "/rounds") pathname = "/rounds.html";

  const file = path.join(ROOT, pathname);
  if (!file.startsWith(ROOT + path.sep)) return sendText(res, 403, "Forbidden");

  fs.stat(file, (err, stat) => {
    if (err || !stat.isFile()) return sendText(res, 404, "Not found");

    res.writeHead(200, {
      "Content-Type": MIME[path.extname(file).toLowerCase()] || "application/octet-stream",
      "Content-Length": stat.size,
      "Cache-Control": "no-cache"
    });
    fs.createReadStream(file).pipe(res);
  });
}

// ---- WebSocket framing (server side) ----

function acceptKey(key) {
  return crypto.createHash("sha1").update(key + WS_GUID).digest("base64");
}

function encodeFrame(payload, opcode) {
  const length = payload.length;
  let header;

  if (length < 126) {
    header = Buffer.from([0x80 | opcode, length]);
  } else if (length < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(length, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeUInt32BE(0, 2);
    header.writeUInt32BE(length, 6);
  }

  return Buffer.concat([header, payload]);
}

// Returns { opcode, payload, rest } or null when more bytes are needed.
function decodeFrame(buffer) {
  if (buffer.length < 2) return null;

  const opcode = buffer[0] & 0x0f;
  const masked = (buffer[1] & 0x80) !== 0;
  let length = buffer[1] & 0x7f;
  let offset = 2;

  if (length === 126) {
    if (buffer.length < 4) return null;
    length = buffer.readUInt16BE(2);
    offset = 4;
  } else if (length === 127) {
    if (buffer.length < 10) return null;
    length = Number(buffer.readBigUInt64BE(2));
    offset = 10;
  }

  const maskLength = masked ? 4 : 0;
  if (buffer.length < offset + maskLength + length) return null;

  const mask = masked ? buffer.subarray(offset, offset + 4) : null;
  const payload = Buffer.from(buffer.subarray(offset + maskLength, offset + maskLength + length));

  if (mask) {
    for (let i = 0; i < payload.length; i++) payload[i] ^= mask[i & 3];
  }

  return { opcode, payload, rest: buffer.subarray(offset + maskLength + length) };
}

// ---- rooms ----

const rooms = new Map();
let nextPeerId = 1;
const peers = new Set();

// Photon adds these values to the room properties the client sends: the room
// size and the timeouts. The game reads the room size from 243, so a room
// without it looks empty.
const ROOM_DEFAULTS = { 243: 2, 245: 0, 246: 0, 248: 1 };
const ROOM_FLAGS_DEFAULT = 35; // open and visible

function newRoom(name) {
  const room = {
    name,
    actors: new Map(),
    properties: { ...ROOM_DEFAULTS },
    masterNr: 1,
    flags: ROOM_FLAGS_DEFAULT
  };
  rooms.set(name, room);
  return room;
}

// A room code carries its region: USW-AYRAQC. The page adds the prefix when
// it creates a room. This keeps the name right when the page does not.
function withRegion(name) {
  const base = String(name || "").trim();
  if (!REGION || !base) return base;
  const prefix = REGION + "-";
  return base.toUpperCase().startsWith(prefix) ? base : prefix + base;
}

// Players type the code by hand, so upper and lower case both work. A player
// may also type the short code without the region prefix, and the room on
// this server still matches.
function findRoom(name) {
  const wanted = String(name || "").trim();
  if (!wanted) return null;

  const candidates = [wanted];
  if (REGION && !wanted.toUpperCase().startsWith(REGION + "-")) {
    candidates.push(REGION + "-" + wanted);
  }

  for (const candidate of candidates) {
    const exact = rooms.get(candidate);
    if (exact) return exact;
    const lower = candidate.toLowerCase();
    for (const room of rooms.values()) {
      if (room.name.toLowerCase() === lower) return room;
    }
  }
  return null;
}

// The client casts this list to int[], so it holds actor numbers only.
function actorListOf(room) {
  return [...room.actors.keys()];
}

// Player properties for a join answer: one entry per actor number.
function propertiesOfAllActors(room) {
  const out = {};
  for (const actor of room.actors.values()) {
    out[actor.nr] = propertiesOfActor(actor);
  }
  return out;
}

function propertiesOfActor(actor) {
  return { 255: actor.nickname || actor.userId, ...(actor.properties || {}) };
}

function gamePropertiesOf(room) {
  return { ...room.properties, [P.MASTER_CLIENT_KEY]: room.masterNr };
}

// Photon over WebSocket sends each message as a text frame:
//   ~m~<length>~m~<base64 bytes>
function textEnvelope(body) {
  return `~m~${body.length}~m~${body}`;
}

// Answers go out as binary WebSocket frames, which is what Photon does.
function send(peer, buffer) {
  if (peer.socket.destroyed) return;
  // The values go in the log too, so a stuck client can be read from outside.
  let values = "";
  try {
    const message = readMessage(buffer);
    if (message && message.params) values = summarise(message.params);
  } catch (error) {
    values = "<unreadable>";
  }
  log(`#${peer.id} send type=${buffer[1] & 0x7f} code=${buffer[2]} len=${buffer.length} ${values}`);
  peer.socket.write(encodeFrame(buffer, 2));
}

// Read one or more ~m~ segments from a text frame.
function onText(peer, text) {
  let rest = text;

  while (rest.startsWith("~m~")) {
    const close = rest.indexOf("~m~", 3);
    if (close < 0) break;

    const length = Number(rest.slice(3, close));
    if (!Number.isFinite(length) || length < 0) break;

    const body = rest.slice(close + 3, close + 3 + length);
    rest = rest.slice(close + 3 + length);

    // A ping is plain text; a Photon message is base64 that starts with 0xf3.
    const bytes = Buffer.from(body, "base64");
    if (bytes.length > 1 && bytes[0] === 0xf3) {
      try {
        onMessage(peer, readMessage(bytes));
      } catch (error) {
        log(`#${peer.id} bad text message: ${error.message} hex=${bytes.toString("hex").slice(0, 120)}`);
      }
      continue;
    }

    peer.socket.write(encodeFrame(Buffer.from(textEnvelope(body), "utf8"), 1));
  }
}

function sendEvent(peer, code, params) {
  send(peer, buildEvent(code, params));
}

function respond(peer, op, code, params) {
  send(peer, buildOperationResponse(op, code, params || {}));
}

function broadcast(room, buffer, except) {
  for (const actor of room.actors.values()) {
    if (except && actor === except) continue;
    send(actor.peer, buffer);
  }
}

// The last log lines stay in memory so a deployed server can be checked from
// outside with /_status?key=... .
const RECENT_LOGS = [];

function log(...args) {
  const line = "[photon] " + args.map(value => (typeof value === "string" ? value : JSON.stringify(value))).join(" ");
  console.log(line);
  if (/hex=f306/.test(line)) return; // keepalive pings are noise
  RECENT_LOGS.push(`${new Date().toISOString()} ${line}`);
  if (RECENT_LOGS.length > 4000) RECENT_LOGS.shift();
}

// ---- Photon operations ----

function onMessage(peer, message) {
  if (!message) return;

  if (message.type === MSG.OPERATION_REQUEST) {
    return handleOperation(peer, message.code, message.params);
  }

  if (message.type === MSG.INIT_REQUEST) {
    log(`#${peer.id} init request`);
    send(peer, buildInitResponse());
    return;
  }

  if (message.type === MSG.INTERNAL_OPERATION_REQUEST) {
    // Ping: give the client's time back (key 1) and add the server time
    // (key 2), the same as Photon does.
    log(`#${peer.id} internal op ${message.code}`, summarise(message.params));
    const answer = { 1: message.params[1] === undefined ? 0 : message.params[1] };
    answer[2] = Date.now() | 0;
    send(peer, buildInternalOperationResponse(message.code, answer));
  }
}

function handleOperation(peer, op, params) {
  const name = Object.keys(OP).find(key => OP[key] === op) || "unknown";
  log(`op ${op} (${name})`, summarise(params));

  switch (op) {
    case OP.AUTHENTICATE:
    case OP.AUTHENTICATE_ONCE:
      return onAuthenticate(peer, op, params);
    case OP.GET_REGIONS:
      return respond(peer, op, 0, { [P.REGION]: ["eu"] });
    case OP.JOIN_LOBBY:
      respond(peer, op, 0, {});
      return sendEvent(peer, EV.GAME_LIST, {});
    case OP.LEAVE_LOBBY:
      return respond(peer, op, 0, {});
    case OP.CREATE_ROOM:
    case OP.JOIN_ROOM:
    case OP.JOIN_RANDOM_ROOM:
      // On the master server the client only gets a ticket and moves to the
      // game server. Rooms live on the game server.
      if (peer.role !== "game") return handOffToGame(peer, op);
      return op === OP.CREATE_ROOM ? onCreateRoom(peer, op, params) : onJoinRoom(peer, op, params);
    case OP.JOIN_BY_CODE:
      return onJoinByCode(peer, op, params);
    case OP.JOIN_RANDOM_ROOM:
      return onJoinRandomRoom(peer, op, params);
    case OP.RAISE_EVENT:
      return onRaiseEvent(peer, op, params);
    case OP.SET_PROPERTIES:
      return onSetProperties(peer, op, params);
    case OP.GET_PROPERTIES:
      return respond(peer, op, 0, {});
    case OP.LEAVE:
      return onLeave(peer, op);
    case OP.CHANGE_GROUPS:
      return respond(peer, op, 0, {});
    default:
      return respond(peer, op, 0, {});
  }
}

// Address of this server as the client sees it: the same host and scheme as the
// page, so a link through a tunnel keeps working. The game expects a full URL,
// like the one Photon Cloud sends.
function masterUrl(peer) {
  return `${peer.base}/Master/`;
}

// A tunnel or a proxy sends the host without a port. The Unity client parses
// the address as host:port, so the default port goes in when it is missing.
function hostWithPort(host, secure) {
  if (/\]:\d+$/.test(host) || /:\d+$/.test(host)) return host;
  return `${host}:${secure ? 443 : PORT}`;
}

function onAuthenticate(peer, op, params) {
  peer.authenticated = true;
  if (!peer.userId) {
    peer.userId = (params[P.USER_ID] && String(params[P.USER_ID])) || "player-" + peer.id;
  }
  if (!peer.token) peer.token = crypto.randomBytes(48).toString("base64");

  log(`authenticate user=${peer.userId} role=${peer.role} version=${params[P.APP_VERSION] || "?"}`);

  // Photon's own game server answers the game-server login with no values at
  // all. The client then sends its room operation again on this connection.
  if (peer.role === "game") return respond(peer, op, 0, {});

  const answer = {
    [P.USER_ID]: peer.userId,
    196: "default",
    [P.SECRET]: peer.token
  };

  // A client that asks for a region must get that region back. Photon does
  // this, and the game picks its region from the answer. Without it every
  // region looks broken and the game starts the region search again.
  const region = params[P.REGION];
  if (typeof region === "string" && region) answer[P.REGION] = region;

  // Only the name server phase sends the client on to the master server.
  // On the master server the client stays on this connection.
  if (peer.role === "name") answer[P.ADDRESS] = masterUrl(peer);

  respond(peer, op, 0, answer);
}

// The game sends the player name in the player properties (key 255).
function nicknameFrom(params) {
  const props = params[249] || params[250];
  if (!props || typeof props !== "object") return null;
  const name = props[255] || props["255"];
  return typeof name === "string" && name ? name : null;
}

function actorFor(peer, room) {
  let nr = 1;
  while (room.actors.has(nr)) nr++;
  const actor = {
    nr,
    userId: peer.userId,
    nickname: peer.nickname || peer.userId,
    peer,
    properties: {}
  };
  room.actors.set(nr, actor);
  peer.room = room;
  peer.actor = actor;
  return actor;
}

// Photon's answer to a create or join on the game server holds exactly these
// values. The player properties come only in a join answer, because the
// creator already knows its own.
function roomResponse(room, actor, includePlayers) {
  const answer = {
    [P.ROOM_FLAGS]: room.flags || ROOM_FLAGS_DEFAULT,
    [P.GAME_PROPERTIES]: gamePropertiesOf(room),
    [P.ACTOR_LIST]: actorListOf(room),
    [P.ACTOR_NR]: actor.nr
  };
  if (includePlayers) answer[P.PLAYER_PROPERTIES] = propertiesOfAllActors(room);
  return answer;
}

function onCreateRoom(peer, op, params) {
  const name = withRegion(params[P.GAME_ID] || "room-" + peer.id);
  const room = rooms.get(name) || newRoom(name);
  // 212 is the room size in the create request; Photon keeps it as 243.
  const maxPlayers = Number(params[212]) > 0 ? Number(params[212]) : ROOM_DEFAULTS[243];
  if (Number(params[P.ROOM_FLAGS]) > 0) room.flags = Number(params[P.ROOM_FLAGS]);
  room.properties = { ...ROOM_DEFAULTS, ...(params[P.GAME_PROPERTIES] || {}), 243: maxPlayers };
  peer.nickname = peer.nickname || nicknameFrom(params);

  const actor = actorFor(peer, room);
  if (room.actors.size === 1) room.masterNr = actor.nr;

  log(`room "${name}" created by actor ${actor.nr}, actors now ${room.actors.size}`);
  respond(peer, op, 0, roomResponse(room, actor, false));

  // The client starts its room logic (OnJoinedRoom) from the join event, so
  // the player who creates the room gets one as well.
  send(peer, buildEvent(EV.JOIN, {
    [P.ACTOR_NR]: actor.nr,
    [P.ACTOR_LIST]: actorListOf(room),
    [P.PLAYER_PROPERTIES]: propertiesOfActor(actor)
  }));
}

function onJoinRoom(peer, op, params) {
  const name = String(params[P.GAME_ID] || "");
  peer.nickname = peer.nickname || nicknameFrom(params);
  return joinRoom(peer, op, name);
}

// The master server sends the client on to the game server with a ticket.
// Photon answers these operations with a ticket (221) and an address (230).
function handOffToGame(peer, op) {
  if (!peer.token) peer.token = crypto.randomBytes(48).toString("base64");
  const answer = {
    [P.SECRET]: peer.token,
    [P.ADDRESS]: `${peer.base}/Game/`
  };

  // A quick match picks the room here. The client then joins that room by
  // name on the game server, so the name must come back with the ticket.
  if (op === OP.JOIN_RANDOM_ROOM) answer[P.GAME_ID] = roomForQuickMatch().name;

  respond(peer, op, 0, answer);
}

// A room with a free seat, or a new one. The game fills a room up to 243.
function roomForQuickMatch() {
  for (const room of rooms.values()) {
    const seats = Number(room.properties && room.properties[243]) || 2;
    if (room.actors.size > 0 && room.actors.size < seats) return room;
  }
  return newRoom(withRegion("room-" + crypto.randomBytes(3).toString("hex").toUpperCase()));
}

// Search a room by the short code the game shows. The code arrives in
// parameter 245, sometimes as bytes, sometimes as text like C2 = 'AYRAQC'.
// The answer is a room list in parameter 222; the client then joins by itself.
function onJoinByCode(peer, op, params) {
  const raw = params[245];
  let text = Buffer.isBuffer(raw) ? raw.toString("utf8") : String(raw || "");
  const quoted = /'([^']+)'/.exec(text);
  if (quoted) text = quoted[1];
  const code = text.trim();

  const room = findRoom(code);
  log(`search by code "${code}": ${room ? "found" : "not found"}`);

  const list = new Map();
  if (room) {
    const info = new Map();
    info.set(243, 2);
    info.set(252, 1);
    info.set(253, true);
    info.set(255, 2);
    info.set("C2", room.name);
    list.set(room.name, info);
  }

  return respond(peer, op, 0, { 222: list });
}

function joinRoom(peer, op, name) {
  const room = findRoom(name);

  if (!room) {
    log(`join failed: no room "${name}"`);
    return respond(peer, op, -2, {});
  }

  const actor = peer.room === room && peer.actor ? peer.actor : actorFor(peer, room);
  log(`room "${name}" joined by actor ${actor.nr} (${actor.nickname}), actors now ${room.actors.size}`);

  respond(peer, op, 0, roomResponse(room, actor, true));

  // Photon sends the join event to every player, the new one included. The
  // client starts its room logic (OnJoinedRoom) from this event.
  const join = buildEvent(EV.JOIN, {
    [P.ACTOR_NR]: actor.nr,
    [P.ACTOR_LIST]: actorListOf(room),
    [P.PLAYER_PROPERTIES]: propertiesOfActor(actor)
  });
  send(peer, join);
  broadcast(room, join, actor);
}

function onJoinRandomRoom(peer, op, params) {
  let room = null;
  for (const candidate of rooms.values()) {
    if (candidate.actors.size > 0 && candidate.actors.size < 4) {
      room = candidate;
      break;
    }
  }

  if (!room) {
    const name = withRegion("room-" + peer.id);
    room = newRoom(name);
    const actor = actorFor(peer, room);
    room.masterNr = actor.nr;
    log(`random join created room "${name}" for actor ${actor.nr}`);
    // The player did not pick the name, so the answer must give it.
    return respond(peer, op, 0, { ...roomResponse(room, actor, true), [P.GAME_ID]: name });
  }

  const actor = peer.room === room && peer.actor ? peer.actor : actorFor(peer, room);
  log(`random join room "${room.name}" by actor ${actor.nr}`);
  respond(peer, op, 0, { ...roomResponse(room, actor, true), [P.GAME_ID]: room.name });
  send(peer, buildEvent(EV.JOIN, {
    [P.ACTOR_NR]: actor.nr,
    [P.ACTOR_LIST]: actorListOf(room),
    [P.PLAYER_PROPERTIES]: propertiesOfActor(actor)
  }));
  broadcast(room, buildEvent(EV.JOIN, {
    [P.ACTOR_NR]: actor.nr,
    [P.ACTOR_LIST]: actorListOf(room),
    [P.PLAYER_PROPERTIES]: propertiesOfActor(actor)
  }), actor);
}

// A game message can hold a value type we do not read yet. Sending it on byte
// for byte keeps the game data exact. The event frame needs the event code
// first and the number of the player who sent it at the end.
function relayRawEvent(peer, payload) {
  const room = peer.room;
  const actor = peer.actor;
  if (!room || !actor) return false;
  if (payload.length < 6 || payload[1] !== 2 || payload[2] !== OP.RAISE_EVENT) return false;

  const count = payload[3];
  const params = payload.subarray(4);

  // The event code sits in parameter 244, written as a byte value.
  let eventCode = 0;
  for (let i = 0; i + 2 < params.length; i++) {
    if (params[i] === 0xf4 && params[i + 1] === 3 && params[i + 2] > 0) {
      eventCode = params[i + 2];
      break;
    }
  }
  if (!eventCode) return false;

  respond(peer, OP.RAISE_EVENT, 0, {});

  const event = Buffer.concat([
    Buffer.from([0xf3, 4, eventCode, (count + 1) & 0xff]),
    params,
    Buffer.from([0xfe, 0x0b, actor.nr & 0xff]) // 254, who sent it
  ]);

  broadcast(room, event, actor);
  log(`relayed event ${eventCode} from actor ${actor.nr} to ${room.actors.size - 1} other player(s)`);
  return true;
}

function onRaiseEvent(peer, op, params) {
  const room = peer.room;
  const actor = peer.actor;
  if (!room || !actor) return respond(peer, op, -2, {});

  const eventCode = params[P.CODE];
  if (eventCode === undefined) return respond(peer, op, 0, {});

  const target = Number(params[P.TARGET_ACTOR] || 0);
  const event = buildEvent(eventCode, {
    [P.CODE]: eventCode,
    [P.DATA]: params[P.DATA] === undefined ? null : params[P.DATA],
    [P.ACTOR_NR]: actor.nr,
    [P.TARGET_ACTOR]: target
  });

  // A message for one player goes to that player only. Sending it to both
  // makes the other client act on it too, and the two then disagree.
  const only = target > 0 ? room.actors.get(target) : null;
  if (only && only !== actor) send(only.peer, event);
  else if (!only) broadcast(room, event, actor);

  respond(peer, op, 0, {});
}

function onSetProperties(peer, op, params) {
  const room = peer.room;
  const actor = peer.actor;
  if (!room || !actor) return respond(peer, op, -2, {});

  // Op 252 sends the player properties in 251 and the room properties in 252.
  // The join request uses 249 and 248 for the same two things, so accept both.
  const playerProps = params[251] || params[P.PLAYER_PROPERTIES];
  const gameProps = params[252] || params[P.GAME_PROPERTIES];

  if (playerProps && typeof playerProps === "object") {
    Object.assign(actor.properties, playerProps);
  }
  if (gameProps && typeof gameProps === "object") {
    Object.assign(room.properties, gameProps);
  }

  log(`actor ${actor.nr} set props ${JSON.stringify(playerProps || {})}`);
  respond(peer, op, 0, {});

  if (params[P.BROADCAST] === false) return;

  // Photon sends one event per kind of property. Key 253 says whose the values
  // are: a player number for player values, and 0 for the room values. A room
  // value sent as a player value never reaches the room, so the other player
  // keeps waiting.
  if (playerProps && typeof playerProps === "object") {
    broadcast(room, buildEvent(EV.PROPERTIES_CHANGED, {
      [P.PROPERTIES]: playerProps, // 251, the new values
      [P.TARGET_ACTOR]: actor.nr,  // 253, the player they belong to
      [P.ACTOR_NR]: actor.nr       // 254, who sent them
    }), actor);
  }

  if (gameProps && typeof gameProps === "object") {
    broadcast(room, buildEvent(EV.PROPERTIES_CHANGED, {
      [P.PROPERTIES]: gameProps,
      [P.TARGET_ACTOR]: 0,         // 253, 0 means the room
      [P.ACTOR_NR]: actor.nr
    }), actor);
  }
}

function onLeave(peer, op) {
  const room = peer.room;
  const actor = peer.actor;
  respond(peer, op, 0, {});
  if (!room || !actor) return;

  room.actors.delete(actor.nr);
  peer.room = null;
  peer.actor = null;

  if (room.masterNr === actor.nr && room.actors.size > 0) {
    room.masterNr = Math.min(...room.actors.keys());
  }

  log(`actor ${actor.nr} left room "${room.name}", actors now ${room.actors.size}`);

  broadcast(room, buildEvent(EV.LEAVE, {
    [P.ACTOR_NR]: actor.nr,
    [P.MASTER_CLIENT_ID]: room.masterNr,
    [P.GAME_PROPERTIES]: gamePropertiesOf(room)
  }));

  // Keep the room for a minute, so a client that reconnects still finds it.
  if (room.actors.size === 0) {
    setTimeout(() => {
      const current = rooms.get(room.name);
      if (current === room && room.actors.size === 0) {
        rooms.delete(room.name);
        log(`room "${room.name}" removed after being empty`);
      }
    }, 60000);
  }
}

function summarise(params) {
  const parts = [];
  for (const [key, value] of Object.entries(params)) {
    let shown;
    if (Buffer.isBuffer(value)) shown = `<${value.length} bytes>`;
    else if (value && typeof value === "object") shown = JSON.stringify(value).slice(0, 120);
    else shown = String(value);
    parts.push(`${key}=${shown}`);
  }
  return parts.join(" ");
}

// ---- WebSocket connection ----

function onConnection(socket, subprotocol, req) {
  const url = new URL(req.url, "http://localhost");
  const orig = url.pathname;
  const proto = String(req.headers["x-forwarded-proto"] || "http").split(",")[0].trim();
  const secure = proto === "https" || Boolean(req.socket.encrypted);
  const host = String(req.headers.host || `127.0.0.1:${PORT}`);

  const peer = {
    id: nextPeerId++,
    socket,
    userId: null,
    nickname: null,
    room: null,
    actor: null,
    role: /game/i.test(url.pathname) ? "game" : /master/i.test(url.pathname) ? "master" : "name",
    token: null,
    openedAt: Date.now(),
    authenticated: false,
    base: `${secure ? "wss" : "ws"}://${hostWithPort(host, secure)}`
  };
  peers.add(peer);

  log(`connect #${peer.id} role=${peer.role} subprotocol=${subprotocol || "none"} orig=${orig}`);

  // Photon opens with an init response, before the client sends anything.
  send(peer, buildInitResponse());
  log(`#${peer.id} headers ${JSON.stringify({
    origin: req.headers.origin,
    protocols: req.headers["sec-websocket-protocol"],
    host: req.headers.host
  })}`);
  socket.setNoDelay(true);

  let buffer = Buffer.alloc(0);

  socket.on("data", chunk => {
    buffer = Buffer.concat([buffer, chunk]);

    for (;;) {
      const frame = decodeFrame(buffer);
      if (!frame) return;
      buffer = frame.rest;

      if (frame.opcode === 8) {
        log(`#${peer.id} close frame`);
        socket.end(encodeFrame(Buffer.alloc(0), 8));
        return;
      }

      if (frame.opcode === 9) {
        socket.write(encodeFrame(frame.payload, 10));
        continue;
      }

      if (frame.opcode === 1) {
        const text = frame.payload.toString("utf8");
        log(`#${peer.id} text frame len=${text.length} head=${text.slice(0, 60)}`);
        onText(peer, text);
        continue;
      }

      if (frame.opcode !== 2) continue;

      log(`#${peer.id} binary frame opcode=${frame.opcode} len=${frame.payload.length} hex=${frame.payload.toString("hex").slice(0, 80)}`);

      // A game event is passed on byte for byte. Reading it and writing it
      // again can change a value type, and the game then reads bad numbers.
      if (frame.payload[0] === 0xf3 && frame.payload[1] === 2 && frame.payload[2] === OP.RAISE_EVENT
        && relayRawEvent(peer, frame.payload)) {
        continue;
      }

      try {
        const message = readMessage(frame.payload);
        onMessage(peer, message);
      } catch (error) {
        log(`#${peer.id} bad message: ${error.message} hex=${frame.payload.toString("hex").slice(0, 120)}`);
        // The game also sends value types we do not read yet. The other player
        // still needs those messages, so pass the bytes on as they came.
        relayRawEvent(peer, frame.payload);
      }
    }
  });

  socket.on("error", error => log(`#${peer.id} socket error: ${error.message}`));
  socket.on("close", (code, reason) => {
    const ms = Date.now() - peer.openedAt;
    const why = reason && reason.length ? ` reason=${reason.toString()}` : "";
    log(`#${peer.id} disconnected after ${ms}ms code=${code}${why} authed=${!!peer.authenticated}`);
    if (peer.actor && peer.room) onLeave(peer, OP.LEAVE);
    peers.delete(peer);
  });
}

const CAPTURE_FILE = path.join(__dirname, "..", "capture.jsonl");

// Frames the page records in capture mode, newest last.
const RECENT_FRAMES = [];

const server = http.createServer((req, res) => {
  // The page posts cross-site, so answer the preflight request.
  if (req.method === "OPTIONS") {
    res.writeHead(204, {
      "Access-Control-Allow-Origin": "*",
      "Access-Control-Allow-Headers": "content-type",
      "Access-Control-Allow-Methods": "POST, GET, OPTIONS"
    });
    res.end();
    return;
  }

  // The health rows on the server page read this, every 15 seconds.
  if (req.method === "GET" && req.url.split("?")[0] === "/health") {
    const body = JSON.stringify({
      status: "ok",
      service: "rounds-server",
      time: new Date().toISOString(),
      uptime_s: Math.round(process.uptime()),
      region: REGION || null,
      rooms: rooms.size,
      players: peers.size
    });
    res.writeHead(200, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store"
    });
    res.end(body);
    return;
  }

  // A room lookup for invite links: lets the client check that a code still
  // names a live room on this region before inviting or joining.
  const roomPath = req.url.split("?")[0];
  if (req.method === "GET" && /^\/room\/[^/]+$/.test(roomPath)) {
    let raw = "";
    try {
      raw = decodeURIComponent(roomPath.slice("/room/".length));
    } catch {
      raw = "";
    }
    const room = findRoom(raw);
    const body = JSON.stringify(room ? {
      ok: true,
      room: {
        name: room.name,
        players: room.actors.size,
        maxPlayers: Number(room.properties && room.properties[243]) || ROOM_DEFAULTS[243]
      },
      region: REGION || null
    } : { ok: false, error: "not_found" });
    res.writeHead(room ? 200 : 404, {
      "Content-Type": "application/json",
      "Access-Control-Allow-Origin": "*",
      "Cache-Control": "no-store"
    });
    res.end(body);
    return;
  }

  // The page sends recorded Photon frames here when it runs in capture mode.
  if (req.method === "POST" && req.url === "/_capture") {
    const parts = [];
    req.on("data", chunk => parts.push(chunk));
    req.on("end", () => {
      const body = Buffer.concat(parts).toString("utf8");
      RECENT_FRAMES.push(body.trim());
      if (RECENT_FRAMES.length > 6000) RECENT_FRAMES.shift();
      try {
        fs.appendFileSync(CAPTURE_FILE, body.trim() + "\n");
      } catch (error) {
        // A deployed server has no writable folder; memory is enough.
      }
      console.log(`[capture] saved ${body.length} bytes`);
      res.writeHead(204, { "Access-Control-Allow-Origin": "*" });
      res.end();
    });
    return;
  }

  // The recorded frames, for comparing a real Photon session with this one.
  if (req.method === "GET" && req.url.startsWith("/_frames")) {
    const url = new URL(req.url, "http://localhost");
    const key = String(process.env.STATUS_KEY || "rounds-debug-2026");
    if (url.searchParams.get("key") !== key) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("not found");
      return;
    }

    res.writeHead(200, { "Content-Type": "text/plain", "Cache-Control": "no-store" });
    res.end(RECENT_FRAMES.join("\n"));
    return;
  }

  // Read what the deployed server sees: rooms, players and the last log lines.
  if (req.method === "GET" && req.url.startsWith("/_status")) {
    const url = new URL(req.url, "http://localhost");
    const key = String(process.env.STATUS_KEY || "rounds-debug-2026");
    if (url.searchParams.get("key") !== key) {
      res.writeHead(404, { "Content-Type": "text/plain" });
      res.end("not found");
      return;
    }

    const body = JSON.stringify({
      now: new Date().toISOString(),
      rooms: [...rooms.values()].map(room => ({
        name: room.name,
        masterNr: room.masterNr,
        actors: [...room.actors.values()].map(actor => ({ nr: actor.nr, user: actor.userId }))
      })),
      peers: [...peers].map(peer => ({
        id: peer.id,
        role: peer.role,
        user: peer.userId,
        room: peer.room ? peer.room.name : null
      })),
      // Keepalive pings fill the buffer, so leave them out of the report.
      // Drop the ping noise, so the room traffic stays visible.
      logs: (url.searchParams.get("ops") === "1"
        ? RECENT_LOGS.filter(line => /op |send type|room "|authenticate|set props/.test(line))
        : RECENT_LOGS.filter(line => !/hex=f306|internal op |code=1 len=/.test(line))
      ).slice(-1500)
    }, null, 2);

    res.writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" });
    res.end(body);
    return;
  }

  serveStatic(req, res);
});

server.on("upgrade", (req, socket) => {
  const key = req.headers["sec-websocket-key"];
  if (!key) {
    socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    return;
  }

  const offered = String(req.headers["sec-websocket-protocol"] || "")
    .split(",")
    .map(item => item.trim())
    .filter(Boolean);

  const chosen = offered.find(item => /^GpBinaryV18$/i.test(item)) || offered[0] || "";

  const headers = [
    "HTTP/1.1 101 Switching Protocols",
    "Upgrade: websocket",
    "Connection: Upgrade",
    `Sec-WebSocket-Accept: ${acceptKey(key)}`
  ];
  if (chosen) headers.push(`Sec-WebSocket-Protocol: ${chosen}`);
  headers.push("", "");

  socket.write(headers.join("\r\n"));
  onConnection(socket, chosen, req);
});

// Tell the orchestrator which rooms this region holds, every five seconds.
// A region with no orchestrator, or no name, skips this.
function reportToOrchestrator() {
  if (!ORCHESTRATOR || !REGION) return;

  const body = JSON.stringify({
    key: REPORT_KEY,
    region: REGION,
    rooms: [...rooms.values()].map(room => room.name),
    players: peers.size
  });

  try {
    const url = new URL(ORCHESTRATOR + "/report");
    const lib = url.protocol === "https:" ? https : http;
    const req = lib.request(url, {
      method: "POST",
      timeout: 3000,
      headers: {
        "content-type": "application/json",
        "content-length": Buffer.byteLength(body)
      }
    }, res => res.resume());
    req.on("timeout", () => req.destroy());
    req.on("error", () => {});
    req.end(body);
  } catch {
    // A report is a hint. A missed one costs nothing.
  }
}

setInterval(reportToOrchestrator, 5000).unref();

server.listen(PORT, HOST, () => {
  console.log(`ROUNDS server page: http://${HOST}:${PORT}/`);
  console.log(`ROUNDS game page: http://${HOST}:${PORT}/rounds`);
  console.log(`Photon server (protocol 1.8): ws://${HOST}:${PORT}${WS_PATH}`);
  if (REGION) console.log(`Region: ${REGION}${ORCHESTRATOR ? " -> " + ORCHESTRATOR : ""}`);
});
