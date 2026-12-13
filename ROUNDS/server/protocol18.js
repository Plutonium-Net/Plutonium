"use strict";

// Photon protocol 1.8 (GpBinaryV18) reader and writer.
// Message layout:
//   0xF3, message type, then body
//   operation request : [op][parameter count byte][key byte, value]...
//   operation response: [op][return code int16 little endian][debug][params]
//   event             : [event code][parameter count][key, value]...

const MAGIC = 0xf3;

// Message type byte, after the 0xF3 magic.
const MSG = {
  INIT_REQUEST: 0,
  INIT_RESPONSE: 1,
  OPERATION_REQUEST: 2,
  OPERATION_RESPONSE: 3,
  EVENT: 4,
  MESSAGE: 5,
  INTERNAL_OPERATION_REQUEST: 6,
  INTERNAL_OPERATION_RESPONSE: 7
};

const TYPE = {
  NULL: 8,
  BOOL_FALSE: 0x1b,
  BOOL_TRUE: 0x1c,
  BOOL: 2,
  BYTE: 3,
  SHORT: 4,
  FLOAT: 5,
  DOUBLE: 6,
  STRING: 7,
  COMPRESSED_INT: 9,
  COMPRESSED_LONG: 0x0a,
  BYTE_ARRAY: 0x43,
  INT_ARRAY: 0x49,
  STRING_ARRAY: 0x47,
  SHORT_ARRAY: 0x44,
  FLOAT_ARRAY: 0x45,
  DOUBLE_ARRAY: 0x46,
  LONG_ARRAY: 0x4a,
  HASHTABLE: 0x15,
  DICTIONARY: 0x14,
  OBJECT_ARRAY: 0x17
};

function readVarint(buf, state) {
  let value = 0;
  let shift = 0;
  for (;;) {
    if (state.o >= buf.length) throw new Error("varint runs past end");
    const byte = buf[state.o++];
    value |= (byte & 0x7f) << shift;
    if ((byte & 0x80) === 0) break;
    shift += 7;
    if (shift > 63) throw new Error("varint too long");
  }
  return value >>> 0;
}

function readString(buf, state) {
  const length = readVarint(buf, state);
  const text = buf.toString("utf8", state.o, state.o + length);
  if (state.o + length > buf.length) throw new Error("string runs past end");
  state.o += length;
  return text;
}

// Inside a table, a byte must stay a byte: the game casts those values back
// to byte, and a plain number would travel as an int and break the cast. So a
// nested byte is tagged, and the writer turns the tag back into a byte.
function readValue(buf, state, nested) {
  if (state.o >= buf.length) throw new Error("value runs past end");
  const type = buf[state.o++];

  switch (type) {
    case TYPE.NULL:
      return null;
    case TYPE.BOOL_FALSE:
      return false;
    case TYPE.BOOL_TRUE:
      return true;
    case TYPE.BOOL:
      return buf[state.o++] !== 0;
    case TYPE.BYTE: {
      const byte = buf[state.o++];
      return nested ? { __byte: byte } : byte;
    }
    case TYPE.SHORT: {
      const value = buf.readInt16LE(state.o);
      state.o += 2;
      return value;
    }
    case TYPE.FLOAT: {
      const value = buf.readFloatLE(state.o);
      state.o += 4;
      return value;
    }
    case TYPE.DOUBLE: {
      const value = buf.readDoubleLE(state.o);
      state.o += 8;
      return value;
    }
    case TYPE.STRING:
      return readString(buf, state);
    case TYPE.COMPRESSED_INT: {
      const raw = readVarint(buf, state);
      return (raw >>> 1) ^ -(raw & 1);
    }
    // Small fixed-width integers: signed and unsigned, byte and short.
    case 0x0b: // int, unsigned byte
      return buf[state.o++];
    case 0x0c: // int, negative byte
      return -buf[state.o++];
    case 0x0d: { // int, unsigned short
      const value = buf.readUInt16LE(state.o);
      state.o += 2;
      return value;
    }
    case 0x0e: { // int, negative short
      const value = -buf.readUInt16LE(state.o);
      state.o += 2;
      return value;
    }
    case 0x0f:
      return buf[state.o++];
    case 0x10:
      return -buf[state.o++];
    case 0x11: {
      const value = buf.readUInt16LE(state.o);
      state.o += 2;
      return value;
    }
    case 0x12: {
      const value = -buf.readUInt16LE(state.o);
      state.o += 2;
      return value;
    }
    case 0x1d:
      return 0;
    case 0x1e:
      return 0;
    case 0x1f:
      return 0;
    case 0x20:
      return 0;
    case 0x21:
      return 0;
    case 0x22:
      return 0;
    case TYPE.COMPRESSED_LONG: {
      let value = 0;
      let shift = 0;
      for (;;) {
        const byte = buf[state.o++];
        value += (byte & 0x7f) * Math.pow(2, shift);
        if ((byte & 0x80) === 0) break;
        shift += 7;
      }
      return (value >>> 1) ^ -(value & 1);
    }
    case TYPE.BYTE_ARRAY: {
      const length = readVarint(buf, state);
      const bytes = buf.subarray(state.o, state.o + length);
      state.o += length;
      return Buffer.from(bytes);
    }
    // Typed arrays hold plain values, with no type byte in front of each one.
    case TYPE.INT_ARRAY: {
      const length = readVarint(buf, state);
      const out = [];
      for (let i = 0; i < length; i++) {
        const raw = readVarint(buf, state);
        out.push((raw >>> 1) ^ -(raw & 1));
      }
      return out;
    }
    case TYPE.STRING_ARRAY: {
      const length = readVarint(buf, state);
      const out = [];
      for (let i = 0; i < length; i++) out.push(readString(buf, state));
      return out;
    }
    case TYPE.SHORT_ARRAY:
    case TYPE.FLOAT_ARRAY:
    case TYPE.DOUBLE_ARRAY:
    case TYPE.LONG_ARRAY: {
      // A typed array keeps the type of its items. The game casts the result
      // back to float[] or short[], so the type must travel with the values.
      const length = readVarint(buf, state);
      const items = [];
      for (let i = 0; i < length; i++) items.push(readArrayItem(buf, state, type));
      return { __typed: type, items };
    }
    case TYPE.OBJECT_ARRAY: {
      const length = readVarint(buf, state);
      const out = [];
      for (let i = 0; i < length; i++) out.push(readValue(buf, state, true));
      return out;
    }
    case TYPE.HASHTABLE: {
      const length = readVarint(buf, state);
      const out = {};
      for (let i = 0; i < length; i++) {
        // A key is a number, not a tagged byte: the writer sends a small
        // number key as a byte anyway.
        const key = readValue(buf, state, false);
        out[String(key)] = readValue(buf, state, true);
      }
      return out;
    }
    case TYPE.DICTIONARY: {
      state.o += 2; // key type and value type bytes
      const length = readVarint(buf, state);
      const out = {};
      for (let i = 0; i < length; i++) {
        // A key is a number, not a tagged byte: the writer sends a small
        // number key as a byte anyway.
        const key = readValue(buf, state, false);
        out[String(key)] = readValue(buf, state, true);
      }
      return out;
    }
    default:
      throw new Error("unsupported V18 type 0x" + type.toString(16));
  }
}

function readMessage(buf) {
  if (buf.length < 2 || buf[0] !== MAGIC) return null;

  const type = buf[1] & 0x7f;
  const state = { o: 2 };
  const message = { type, code: 0, returnCode: 0, debug: null, params: {} };

  if (type === MSG.OPERATION_REQUEST || type === MSG.INTERNAL_OPERATION_REQUEST) {
    message.code = buf[state.o++];
    readParams(buf, state, message);
  } else if (type === MSG.OPERATION_RESPONSE || type === MSG.INTERNAL_OPERATION_RESPONSE) {
    message.code = buf[state.o++];
    message.returnCode = buf.readInt16LE(state.o);
    state.o += 2;
    message.debug = readValue(buf, state);
    readParams(buf, state, message);
  } else if (type === MSG.EVENT) {
    message.code = buf[state.o++];
    readParams(buf, state, message);
  } else {
    message.raw = Buffer.from(buf.subarray(2));
  }

  return message;
}

function readParams(buf, state, message) {
  if (state.o >= buf.length) return;
  const count = buf[state.o++];
  for (let i = 0; i < count; i++) {
    const key = buf[state.o++];
    message.params[key] = readValue(buf, state);
  }
}

// ---- writing ----

// Photon keys are numbers (255, 248, ...) or names ("C2"). A key a client
// reads back as an int must be written as an int, so turn number-like strings
// back into numbers.
function keyOf(key) {
  if (typeof key === "string" && /^-?\d+$/.test(key)) return Number(key);
  return key;
}

// Photon writes an integer key of a table as a byte, not as an int. The client
// keeps that type and looks the key up as a byte. Key 248 (the master player
// number) is one of them: with an int key the lookup misses, and the game does
// not know that it is the master. So the key type must be exact here.
let actorKeyMode = false;
let tableDepth = 0;

function writeKey(out, key) {
  const value = keyOf(key);
  // The player property table (249) is keyed by the player number, and the
  // client casts those keys to int, so they must stay ints.
  if (!actorKeyMode && typeof value === "number" && Number.isInteger(value) && value >= 0 && value <= 255) {
    out.push(TYPE.BYTE);
    out.push(value);
    return;
  }
  writeValue(out, value);
}

function writeVarint(out, value) {
  let left = value >>> 0;
  while (left >= 0x80) {
    out.push((left & 0x7f) | 0x80);
    left >>>= 7;
  }
  out.push(left);
}

function writeString(out, text) {
  const bytes = Buffer.from(String(text), "utf8");
  writeVarint(out, bytes.length);
  for (const byte of bytes) out.push(byte);
}

// One item of a typed array. These hold plain values, so the size comes from
// the array type, not from a type byte in front of the item.
function readArrayItem(buf, state, type) {
  switch (type) {
    case TYPE.SHORT_ARRAY: {
      const value = buf.readInt16LE(state.o);
      state.o += 2;
      return value;
    }
    case TYPE.FLOAT_ARRAY: {
      const value = buf.readFloatLE(state.o);
      state.o += 4;
      return value;
    }
    case TYPE.DOUBLE_ARRAY: {
      const value = buf.readDoubleLE(state.o);
      state.o += 8;
      return value;
    }
    case TYPE.LONG_ARRAY: {
      const value = buf.readBigInt64LE(state.o);
      state.o += 8;
      return Number(value);
    }
    default:
      throw new Error("unknown array type " + type);
  }
}

function writeArrayItem(out, type, item) {
  const buffer = Buffer.alloc(8);
  switch (type) {
    case TYPE.SHORT_ARRAY:
      buffer.writeInt16LE(Number(item), 0);
      for (let i = 0; i < 2; i++) out.push(buffer[i]);
      return;
    case TYPE.FLOAT_ARRAY:
      buffer.writeFloatLE(Number(item), 0);
      for (let i = 0; i < 4; i++) out.push(buffer[i]);
      return;
    case TYPE.DOUBLE_ARRAY:
      buffer.writeDoubleLE(Number(item), 0);
      for (let i = 0; i < 8; i++) out.push(buffer[i]);
      return;
    case TYPE.LONG_ARRAY:
      buffer.writeBigInt64LE(BigInt(Math.trunc(Number(item))), 0);
      for (let i = 0; i < 8; i++) out.push(buffer[i]);
      return;
    default:
      throw new Error("unknown array type " + type);
  }
}

function writeValue(out, value) {
  // A typed array goes out with the same type it came in with.
  if (value && typeof value === "object" && typeof value.__typed === "number") {
    out.push(value.__typed);
    writeVarint(out, value.items.length);
    for (const item of value.items) writeArrayItem(out, value.__typed, item);
    return;
  }

  // A byte that came in inside a table goes out as a byte again.
  if (value && typeof value === "object" && typeof value.__byte === "number") {
    out.push(TYPE.BYTE);
    out.push(value.__byte & 0xff);
    return;
  }

  if (value === null || value === undefined) {
    out.push(TYPE.NULL);
    return;
  }

  if (typeof value === "boolean") {
    out.push(value ? TYPE.BOOL_TRUE : TYPE.BOOL_FALSE);
    return;
  }

  if (typeof value === "number") {
    if (Number.isInteger(value) && value >= -2147483648 && value <= 2147483647) {
      out.push(TYPE.COMPRESSED_INT);
      writeVarint(out, ((value << 1) ^ (value >> 31)) >>> 0);
      return;
    }
    out.push(TYPE.DOUBLE);
    const buffer = Buffer.alloc(8);
    buffer.writeDoubleLE(value, 0);
    for (const byte of buffer) out.push(byte);
    return;
  }

  if (typeof value === "string") {
    out.push(TYPE.STRING);
    writeString(out, value);
    return;
  }

  if (Buffer.isBuffer(value)) {
    out.push(TYPE.BYTE_ARRAY);
    writeVarint(out, value.length);
    for (const byte of value) out.push(byte);
    return;
  }

  if (Array.isArray(value)) {
    // Photon has a type for int lists and one for string lists. The game
    // casts these back to int[] and string[], so the type must be exact.
    if (value.length > 0 && value.every(item => typeof item === "number" && Number.isInteger(item))) {
      out.push(TYPE.INT_ARRAY);
      writeVarint(out, value.length);
      for (const item of value) writeVarint(out, ((item << 1) ^ (item >> 31)) >>> 0);
      return;
    }

    if (value.length > 0 && value.every(item => typeof item === "string")) {
      out.push(TYPE.STRING_ARRAY);
      writeVarint(out, value.length);
      for (const item of value) writeString(out, item);
      return;
    }

    out.push(TYPE.OBJECT_ARRAY);
    writeVarint(out, value.length);
    for (const item of value) writeValue(out, item);
    return;
  }

  if (value instanceof Map) {
    out.push(TYPE.HASHTABLE);
    writeVarint(out, value.size);
    // A table inside the player table holds property codes, not player
    // numbers, so those keys are bytes again.
    const outerMode = actorKeyMode;
    if (tableDepth > 0) actorKeyMode = false;
    tableDepth++;
    for (const [key, item] of value) {
      writeKey(out, key);
      writeValue(out, item);
    }
    tableDepth--;
    actorKeyMode = outerMode;
    return;
  }

  if (typeof value === "object") {
    const entries = Object.entries(value);
    out.push(TYPE.HASHTABLE);
    writeVarint(out, entries.length);
    const outerMode = actorKeyMode;
    if (tableDepth > 0) actorKeyMode = false;
    tableDepth++;
    for (const [key, item] of entries) {
      writeKey(out, key);
      writeValue(out, item);
    }
    tableDepth--;
    actorKeyMode = outerMode;
    return;
  }

  throw new Error("cannot write value of type " + typeof value);
}

// The player table (249) is keyed by player number in a join answer, but by
// property code in a join event. The game casts the number keys to int and the
// property keys to byte, so the two messages need different key types.
function writeParams(out, params, playerKeysAsInts) {
  const entries = Object.entries(params || {});
  out.push(entries.length & 0xff);
  for (const [key, value] of entries) {
    out.push(Number(key) & 0xff);
    const previous = actorKeyMode;
    actorKeyMode = playerKeysAsInts === true && Number(key) === 249;
    writeValue(out, value);
    actorKeyMode = previous;
  }
}

function buildOperationResponse(opCode, returnCode, params) {
  const out = [MAGIC, MSG.OPERATION_RESPONSE, opCode & 0xff];
  out.push(returnCode & 0xff, (returnCode >> 8) & 0xff);
  out.push(TYPE.NULL); // debug message
  // A join answer lists the players by their number, so those keys are ints.
  writeParams(out, params, true);
  return Buffer.from(out);
}

function buildEvent(eventCode, params) {
  const out = [MAGIC, MSG.EVENT, eventCode & 0xff];
  writeParams(out, params);
  return Buffer.from(out);
}

// The client pings with an internal operation request (type 6) and waits for
// this answer. Without it, the client closes the socket.
function buildInternalOperationResponse(opCode, params) {
  const out = [MAGIC, MSG.INTERNAL_OPERATION_RESPONSE, opCode & 0xff, 0, 0, TYPE.NULL];
  writeParams(out, params);
  return Buffer.from(out);
}

// Answer to the init request (type 0).
function buildInitResponse() {
  return Buffer.from([MAGIC, MSG.INIT_RESPONSE, 0]);
}

module.exports = {
  MAGIC,
  MSG,
  TYPE,
  readMessage,
  buildOperationResponse,
  buildInternalOperationResponse,
  buildInitResponse,
  buildEvent,
  writeValue
};
