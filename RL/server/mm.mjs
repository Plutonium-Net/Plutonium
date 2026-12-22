// Local matchmaking + match-room server for the Rocket League web port.
//
// It speaks the same protocol as the port's Cloudflare Worker (/mm), as the
// page code expects it:
//   POST /mm/v1/hello, GET /mm/v1/ping, /v1/modes, /v1/ice, /v1/population
//   POST /mm/v1/result
//   WS   /mm/v1/population?cid=...        (online count)
//   WS   /mm/v1/queue?mode&t&rtt          (matchmaking queue)
//   WS   /mm/v1/room/<id>?t=<token>       (room JSON + binary datagram relay)
//
// Room roles: the player in slot 0 is the host (runs the listen server in the
// game). Slots alternate teams: slot % 2 (0 = blue, 1 = orange).
// Datagram frames: [1, toSlot, ...payload] from a page; the room forwards
// [1, fromSlot, ...payload] to the target slot.
import crypto from "node:crypto";
import { WebSocketServer } from "ws";

const MAX_DATAGRAM = 4096;
const QUEUE_TIMEOUT_MS = 5 * 60 * 1000;
const ROOM_SETUP_TIMEOUT_MS = 180 * 1000;
const MATCH_IDLE_TIMEOUT_MS = 60 * 60 * 1000;
const TOKEN_TTL_MS = 23 * 60 * 60 * 1000;

// label, players per team, rated, arena package, extra travel options, available
const MODES = {
  "casual-1v1":        { label: "Casual 1v1",       team: 1, rated: false, arena: "EuroStadium_P", options: "" },
  "casual-2v2":        { label: "Casual 2v2",       team: 2, rated: false, arena: "EuroStadium_P", options: "" },
  "casual-3v3":        { label: "Casual 3v3",       team: 3, rated: false, arena: "EuroStadium_P", options: "" },
  "casual-4v4":        { label: "Casual 4v4",       team: 4, rated: false, arena: "EuroStadium_P", options: "" },
  "casual-largeparty": { label: "Large Party 4v4",  team: 4, rated: false, arena: "EuroStadium_P", options: "" },
  "competitive-1v1":   { label: "Competitive 1v1",  team: 1, rated: true,  arena: "EuroStadium_P", options: "" },
  "competitive-2v2":   { label: "Competitive 2v2",  team: 2, rated: true,  arena: "EuroStadium_P", options: "" },
  "competitive-3v3":   { label: "Competitive 3v3",  team: 3, rated: true,  arena: "EuroStadium_P", options: "" },
  "competitive-4v4":   { label: "Competitive 4v4",  team: 4, rated: true,  arena: "EuroStadium_P", options: "" },
  // extra modes: the game needs the matching GameInfo travel option, not set up yet
  "extra-hoops":       { label: "Hoops",            team: 2, rated: false, available: false, reason: "not set up on this server yet" },
  "extra-rumble":      { label: "Rumble",           team: 3, rated: false, available: false, reason: "not set up on this server yet" },
  "extra-dropshot":    { label: "Dropshot",         team: 3, rated: false, available: false, reason: "not set up on this server yet" },
  "extra-snowday":     { label: "Snow Day",         team: 3, rated: false, available: false, reason: "not set up on this server yet" },
  "arcade-heatseeker": { label: "Heatseeker",       team: 2, rated: false, available: false, reason: "not set up on this server yet" },
  "arcade-spikerush":  { label: "Spike Rush",       team: 2, rated: false, available: false, reason: "not set up on this server yet" },
};

const tokens = new Map();    // token -> { name, pid, created }
const queues = new Map();    // mode -> [{ ws, token, name, pid, rtt, timer, alive }]
const rooms = new Map();     // roomId -> room
const presenceSockets = new Set(); // population sockets
const presenceCids = new Map();    // cid -> { ws, count? }

const log = (...a) => console.log("[mm]", ...a);
const json = (ws, obj) => { try { if (ws && ws.readyState === 1) ws.send(JSON.stringify(obj)); } catch {} };
const tokenPlayer = t => { const p = tokens.get(t); return p && Date.now() - p.created < TOKEN_TTL_MS ? p : null; };
const onlineCount = () => new Set([...presenceSockets].map(s => s._who).filter(Boolean)).size;

function broadcastPopulation() {
  const count = { op: "count", online: Math.max(1, onlineCount()) };
  for (const ws of presenceSockets) json(ws, count);
}

function removeFromQueues(ws) {
  for (const [mode, list] of queues) {
    const i = list.findIndex(e => e.ws === ws);
    if (i >= 0) { clearTimeout(list[i].timer); list.splice(i, 1); }
    if (!list.length) queues.delete(mode);
  }
}

function updateQueueWaiting(mode) {
  const list = queues.get(mode);
  if (!list) return;
  const need = MODES[mode].team * 2;
  for (const e of list) {
    json(e.ws, { op: "queued", mode, label: MODES[mode].label, waiting: list.length, need, region: "local", rtt: e.rtt || 0 });
  }
}

function tryMatch(mode) {
  const list = queues.get(mode);
  const def = MODES[mode];
  if (!list || !def || def.available === false) return;
  const need = def.team * 2;
  while (list.length >= need) {
    const picked = list.splice(0, need);
    for (const e of picked) clearTimeout(e.timer);
    const room = createRoom(mode, picked);
    for (const e of picked) json(e.ws, { op: "matched", ...room.info });
    // the queue sockets are closed by the pages; wake any leftover ones
    for (const e of picked) setTimeout(() => { try { e.ws.close(1000, "matched"); } catch {} }, 200);
  }
  if (!list.length) queues.delete(mode);
}

function createRoom(mode, entries) {
  const def = MODES[mode];
  const id = crypto.randomBytes(8).toString("hex");
  const players = entries.map((e, slot) => ({
    slot, name: e.name, pid: e.pid, team: slot % 2, rating: 600,
  }));
  const room = {
    id, mode, label: def.label, arena: def.arena, options: def.options, rated: !!def.rated,
    players, sockets: new Map(), tokens: new Map(), ready: new Set(), started: false,
    created: Date.now(), lastActivity: Date.now(), closed: false, expiry: null, idle: null,
  };
  entries.forEach((e, slot) => room.tokens.set(e.token, slot));
  room.info = { room: id, mode, label: room.label, arena: room.arena, options: room.options, rated: room.rated, players };
  room.expiry = setTimeout(() => {
    if (!room.started) expireRoom(room, "the match did not start in time");
  }, ROOM_SETUP_TIMEOUT_MS);
  rooms.set(id, room);
  log(`room ${id}: ${mode} formed with ${players.length} players: ${players.map(p => `${p.slot}:${p.name}`).join(", ")}`);
  return room;
}

function closeRoomSocket(ws) {
  try { ws.close(1000, "room closed"); } catch {}
}

function expireRoom(room, reason) {
  if (room.closed) return;
  room.closed = true;
  clearTimeout(room.expiry); clearTimeout(room.idle);
  for (const ws of room.sockets.values()) { json(ws, { op: "expired", message: reason }); closeRoomSocket(ws); }
  room.sockets.clear();
  rooms.delete(room.id);
  log(`room ${room.id}: expired (${reason})`);
}

function touchRoom(room) { room.lastActivity = Date.now(); }

function roomPlayersForSend(room) {
  // every player who is still in the room, in slot order
  return room.players.map(p => ({ slot: p.slot, name: p.name, pid: p.pid, team: p.team, rating: p.rating }));
}

function broadcastState(room) {
  const state = { op: "state", players: roomPlayersForSend(room), started: room.started };
  for (const ws of room.sockets.values()) json(ws, state);
}

function onRoomConnection(ws, room, slot) {
  // a reconnect with the same token takes the same slot back
  const old = room.sockets.get(slot);
  room.sockets.set(slot, ws);
  if (old && old !== ws) { try { old.close(1000, "replaced"); } catch {} }
  touchRoom(room);
  json(ws, {
    op: "joined", slot, port: 7777, arena: room.arena, mode: room.mode, rated: room.rated,
    label: room.label, options: room.options, players: roomPlayersForSend(room),
  });
  broadcastState(room);
  log(`room ${room.id}: slot ${slot} joined (${room.sockets.size}/${room.players.length} connected)`);

  ws._room = room; ws._slot = slot;

  ws.on("message", (data, isBinary) => {
    touchRoom(room);
    if (isBinary) {
      const buf = Buffer.isBuffer(data) ? data : Buffer.from(data);
      if (buf.length < 3 || buf[0] !== 1) return;
      const to = buf[1];
      const target = room.sockets.get(to);
      if (!target) return;
      // inbound [1, to, ...payload] -> outbound [1, from, ...payload]
      const out = Buffer.allocUnsafe(buf.length);
      out[0] = 1; out[1] = slot;
      buf.copy(out, 2, 2);
      try { if (target.readyState === 1) target.send(out, { binary: true }); } catch {}
      return;
    }
    let msg = null;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!msg || typeof msg !== "object") return;
    if (msg.op === "ready") {
      room.ready.add(slot);
      for (const [s, other] of room.sockets) if (s !== slot) json(other, { op: "ready" });
      broadcastState(room);
    } else if (msg.op === "listening") {
      if (slot !== 0) return;
      room.started = true;
      clearTimeout(room.expiry);
      broadcastState(room);
      for (const [s, other] of room.sockets) if (s !== 0) json(other, { op: "connect", address: "10.77.0.1" });
      log(`room ${room.id}: host is listening; told ${room.sockets.size - 1} client(s) to connect`);
    } else if (msg.op === "rtc") {
      const target = room.sockets.get(msg.to);
      if (target) json(target, { ...msg, from: slot });
    } else if (msg.op === "ping") {
      json(ws, { op: "pong" });
    }
    // "leave" and other ops: ignored
  });

  ws.on("close", () => {
    if (room.sockets.get(slot) === ws) room.sockets.delete(slot);
    if (room.closed) return;
    if (slot === 0) {
      // the host gone: the others can no longer play this match
      room.closed = true;
      clearTimeout(room.expiry); clearTimeout(room.idle);
      for (const other of room.sockets.values()) { json(other, { op: "host-left" }); closeRoomSocket(other); }
      room.sockets.clear();
      rooms.delete(room.id);
      log(`room ${room.id}: host left`);
    } else {
      broadcastState(room);
      log(`room ${room.id}: slot ${slot} left (${room.sockets.size}/${room.players.length} connected)`);
    }
  });
  ws.on("error", () => {});
}

function handleUpgrade(req, socket, head, wss) {
  let url;
  try { url = new URL(req.url, "http://localhost"); } catch { socket.destroy(); return; }
  const p = url.pathname;
  const ok = p.startsWith("/mm/v1/population") || p.startsWith("/mm/v1/queue") || p.startsWith("/mm/v1/room/");
  if (!ok) { socket.destroy(); return; }
  wss.handleUpgrade(req, socket, head, ws => {
    ws.on("error", () => {});
    const q = url.searchParams;
    if (p === "/mm/v1/population") return onPopulationSocket(ws, q);
    if (p === "/mm/v1/queue") return onQueueSocket(ws, q);
    if (p.startsWith("/mm/v1/room/")) return onRoomSocket(ws, q, decodeURIComponent(p.slice("/mm/v1/room/".length)));
  });
}

function onPopulationSocket(ws, q) {
  ws._who = q.get("cid") || "anon";
  presenceSockets.add(ws);
  json(ws, { op: "count", online: Math.max(1, onlineCount()) });
  ws.on("message", data => {
    let msg = null;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (msg && msg.op === "ping") json(ws, { op: "count", online: Math.max(1, onlineCount()) });
  });
  ws.on("close", () => { presenceSockets.delete(ws); });
}

function onQueueSocket(ws, q) {
  const mode = q.get("mode") || "";
  const token = q.get("t") || "";
  const player = tokenPlayer(token);
  ws.on("error", () => {});
  if (!player || !MODES[mode] || MODES[mode].available === false) {
    json(ws, { op: "error", error: !player ? "unknown player token" : "mode not available" });
    try { ws.close(4003, "rejected"); } catch {}
    return;
  }
  const entry = { ws, token, name: player.name, pid: player.pid, rtt: Number(q.get("rtt")) || 0, timer: null };
  entry.timer = setTimeout(() => {
    const list = queues.get(mode);
    if (list) { const i = list.indexOf(entry); if (i >= 0) list.splice(i, 1); if (!list.length) queues.delete(mode); else updateQueueWaiting(mode); }
    json(ws, { op: "queue-closed" });
    try { ws.close(1000, "queue timeout"); } catch {}
  }, QUEUE_TIMEOUT_MS);
  if (!queues.has(mode)) queues.set(mode, []);
  queues.get(mode).push(entry);
  log(`queue ${mode}: ${player.name} searching (${queues.get(mode).length}/${MODES[mode].team * 2})`);
  updateQueueWaiting(mode);
  tryMatch(mode);
  ws.on("message", data => {
    let msg = null;
    try { msg = JSON.parse(data.toString()); } catch { return; }
    if (!msg) return;
    if (msg.op === "ping") json(ws, { op: "queued", mode, label: MODES[mode].label, waiting: queues.get(mode)?.length || 1, need: MODES[mode].team * 2, region: "local", rtt: entry.rtt });
    else if (msg.op === "cancel") { removeFromQueues(ws); try { ws.close(1000, "cancelled"); } catch {} }
  });
  ws.on("close", () => { removeFromQueues(ws); });
}

function onRoomSocket(ws, q, roomId) {
  const token = q.get("t") || "";
  const room = rooms.get(roomId);
  const player = tokenPlayer(token);
  const slot = room && player ? room.tokens.get(token) ?? -1 : -1;
  if (!room || room.closed || slot < 0) {
    json(ws, { op: "error", error: "room not found" });
    try { ws.close(4004, "room not found"); } catch {}
    return;
  }
  onRoomConnection(ws, room, slot);
}

function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    let n = 0;
    req.on("data", c => { n += c.length; if (n > 64 * 1024) { reject(new Error("body too large")); req.destroy(); } else chunks.push(c); });
    req.on("end", () => resolve(Buffer.concat(chunks).toString("utf8")));
    req.on("error", reject);
  });
}

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj);
  res.writeHead(status, {
    "Content-Type": "application/json; charset=utf-8",
    "Cache-Control": "no-store",
    "Access-Control-Allow-Origin": "*",
    "Content-Length": Buffer.byteLength(body),
  });
  res.end(body);
}

export async function handleMmHttp(req, res, urlPath) {
  if (!urlPath.startsWith("/mm/")) return false;
  const route = urlPath.slice(3); // "/v1/..."
  const cors = {
    "Access-Control-Allow-Origin": "*",
    "Access-Control-Allow-Headers": "Content-Type, Authorization",
    "Access-Control-Allow-Methods": "GET, POST, OPTIONS",
  };
  if (req.method === "OPTIONS") { res.writeHead(204, cors); res.end(); return true; }

  try {
    if (route === "/v1/ping" && req.method === "GET") {
      sendJson(res, 200, { ok: true, pong: Date.now(), server: "local" });
      return true;
    }
    if (route === "/v1/modes" && req.method === "GET") {
      const modes = {};
      for (const [key, m] of Object.entries(MODES)) {
        modes[key] = {
          label: m.label, available: m.available !== false, rated: !!m.rated,
          teamSize: m.team, players: m.team * 2,
          ...(m.available === false ? { reason: m.reason } : { arena: m.arena, options: m.options }),
        };
      }
      sendJson(res, 200, { modes });
      return true;
    }
    if (route === "/v1/ice" && req.method === "GET") {
      // no STUN/TURN: pages on the same network use host candidates; the relay always works
      sendJson(res, 200, { iceServers: [] });
      return true;
    }
    if (route === "/v1/population" && req.method === "GET") {
      sendJson(res, 200, {
        online: Math.max(1, onlineCount()),
        inQueue: [...queues.values()].reduce((n, l) => n + l.length, 0),
        inMatch: [...rooms.values()].reduce((n, r) => n + r.sockets.size, 0),
      });
      return true;
    }
    if (route === "/v1/hello" && req.method === "POST") {
      const body = JSON.parse((await readBody(req)) || "{}");
      const name = String(body.name || "").trim().slice(0, 20);
      const pid = Number(body.pid) | 0;
      if (name.length < 2) { sendJson(res, 400, { error: "bad name" }); return true; }
      const token = crypto.randomBytes(24).toString("base64url");
      tokens.set(token, { name, pid: pid || 1, created: Date.now() });
      if (tokens.size > 5000) { // prune old tokens
        for (const [t, p] of tokens) if (Date.now() - p.created > TOKEN_TTL_MS || tokens.size > 4000) tokens.delete(t);
      }
      sendJson(res, 200, {
        token,
        player: { name, pid: pid || 1, rating: 600, level: 1 },
        region: { colo: "LOCAL", country: "LAN" },
      });
      return true;
    }
    if (route === "/v1/leaderboard" && req.method === "GET") {
      sendJson(res, 200, { top: [] });
      return true;
    }
    if (route === "/v1/result" && req.method === "POST") {
      const auth = String(req.headers.authorization || "").replace(/^Bearer\s+/i, "");
      if (!tokenPlayer(auth)) { sendJson(res, 401, { error: "unknown player token" }); return true; }
      let body = {};
      try { body = JSON.parse((await readBody(req)) || "{}"); } catch {}
      const home = Number(body.home) | 0, away = Number(body.away) | 0;
      log(`result room ${body.room}: ${home} - ${away}`);
      sendJson(res, 200, { ok: true, home, away });
      return true;
    }
    sendJson(res, 404, { error: "not found" });
    return true;
  } catch (e) {
    sendJson(res, 400, { error: String(e.message || e) });
    return true;
  }
}

export function createMmWebSocketServer() {
  const wss = new WebSocketServer({ noServer: true });
  return {
    wss,
    handleUpgrade: (req, socket, head) => handleUpgrade(req, socket, head, wss),
    stats: () => ({ rooms: rooms.size, queues: [...queues].map(([m, l]) => [m, l.length]), tokens: tokens.size }),
  };
}
