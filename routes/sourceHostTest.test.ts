import { afterAll, expect, test } from "bun:test";
import Fastify from "fastify";
import { sourceHostTestRoutes } from "./sourceHostTest";

const realFetch = globalThis.fetch;
afterAll(() => {
  globalThis.fetch = realFetch;
});

async function app() {
  const server = Fastify();
  await server.register(sourceHostTestRoutes);
  return server;
}

test("loads the Rickroll stream through a proxy base URL", async () => {
  let seen = "";
  let range = "";
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    seen = String(input);
    range = new Headers(init?.headers).get("range") || "";
    return new Response(new Uint8Array(4096), {
      status: 206,
      headers: {
        "content-type": "audio/mp4",
        "content-range": "bytes 0-4095/3447032",
      },
    });
  }) as typeof fetch;

  try {
    const res = await (await app()).inject({
      method: "POST",
      url: "/api/music/source-host/test",
      payload: { url: "https://api.plutoniumnet.work/music/" },
    });
    expect(res.statusCode).toBe(200);
    expect(seen).toBe(
      "https://api.plutoniumnet.work/music/api/music/stream?id=dQw4w9WgXcQ&source=ytm",
    );
    expect(range).toBe("bytes=0-65535");
    expect(res.json()).toMatchObject({
      ok: true,
      base: "https://api.plutoniumnet.work/music",
      apiBase: "https://api.plutoniumnet.work/music/api/music",
      status: 206,
      contentType: "audio/mp4",
      contentRange: "bytes 0-4095/3447032",
      bytes: 4096,
      error: "",
    });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("works with a root MAPI base and with a URL that already ends in /api/music", async () => {
  const server = await app();
  for (const url of ["https://mapi-asia.plutoniumnet.work", "https://mapi-asia.plutoniumnet.work/api/music"]) {
    let seen = "";
    globalThis.fetch = (async (input: string | URL | Request) => {
      seen = String(input);
      return new Response(new Uint8Array(10), {
        status: 206,
        headers: { "content-type": "audio/mp4" },
      });
    }) as typeof fetch;
    try {
      const res = await server.inject({
        method: "POST",
        url: "/api/music/source-host/test",
        payload: { url },
      });
      expect(res.json()).toMatchObject({ ok: true, base: "https://mapi-asia.plutoniumnet.work" });
      expect(seen).toBe(
        "https://mapi-asia.plutoniumnet.work/api/music/stream?id=dQw4w9WgXcQ&source=ytm",
      );
    } finally {
      globalThis.fetch = realFetch;
    }
  }
});

test("reports HTTP errors, non-audio replies, and bad input", async () => {
  const server = await app();
  const run = async (response: Response) => {
    globalThis.fetch = (async () => response) as unknown as typeof fetch;
    try {
      return (await server.inject({
        method: "POST",
        url: "/api/music/source-host/test",
        payload: { url: "https://mapi-asia.plutoniumnet.work" },
      })).json();
    } finally {
      globalThis.fetch = realFetch;
    }
  };

  expect(
    await run(
      new Response(JSON.stringify({ error: "All stream sources failed", detail: "bot check" }), {
        status: 502,
        headers: { "content-type": "application/json" },
      }),
    ),
  ).toMatchObject({
    ok: false,
    status: 502,
    error: "HTTP 502",
    snippet: JSON.stringify({ error: "All stream sources failed", detail: "bot check" }),
  });

  expect(
    await run(new Response("<html>hello</html>", { headers: { "content-type": "text/html" } })),
  ).toMatchObject({
    ok: false,
    status: 200,
    error: "The server returned text/html instead of audio.",
  });

  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    return Response.json({});
  }) as unknown as typeof fetch;
  try {
    for (const payload of [{}, { url: "ftp://mapi.test" }, { url: "http://" }]) {
      const res = await server.inject({
        method: "POST",
        url: "/api/music/source-host/test",
        payload,
      });
      expect(res.statusCode).toBe(400);
    }
    expect(called).toBe(false);
  } finally {
    globalThis.fetch = realFetch;
  }
});
