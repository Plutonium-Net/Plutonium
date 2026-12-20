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

test("a host that answers the search shape passes and returns sample tracks", async () => {
  let seen = "";
  let origin = "";
  globalThis.fetch = (async (input: string | URL | Request, init?: RequestInit) => {
    seen = String(input);
    origin = new Headers(init?.headers).get("origin") || "";
    return Response.json({
      data: {
        items: [
          { title: "Song One", duration: 213, artists: [{ name: "Band" }] },
          { title: "Song Two", duration: 180, artist: "Other" },
        ],
      },
    });
  }) as typeof fetch;

  try {
    const res = await (await app()).inject({
      method: "POST",
      url: "/api/music/source-host/test",
      payload: { url: "mirror.test" },
    });
    expect(res.statusCode).toBe(200);
    expect(seen).toBe("https://mirror.test/search/?s=test&limit=3");
    expect(origin).toBe("https://listen.tidal.com");
    expect(res.json()).toMatchObject({
      ok: true,
      base: "https://mirror.test",
      status: 200,
      itemCount: 2,
      error: "",
      sample: [
        { title: "Song One", artist: "Band", duration: 213 },
        { title: "Song Two", artist: "Other", duration: 180 },
      ],
    });
  } finally {
    globalThis.fetch = realFetch;
  }
});

test("non-2xx, non-JSON, and wrong JSON shapes fail with a useful error", async () => {
  const server = await app();
  const run = async (response: Response) => {
    globalThis.fetch = (async () => response) as unknown as typeof fetch;
    try {
      return (await server.inject({
        method: "POST",
        url: "/api/music/source-host/test",
        payload: { url: "https://mirror.test" },
      })).json();
    } finally {
      globalThis.fetch = realFetch;
    }
  };

  expect(await run(new Response("forbidden", { status: 403 }))).toMatchObject({
    ok: false,
    status: 403,
    error: "HTTP 403",
    snippet: "forbidden",
  });
  expect(await run(new Response("<html>hello</html>", { headers: { "content-type": "text/html" } }))).toMatchObject({
    ok: false,
    status: 200,
    error: "Response is not JSON (text/html).",
  });
  expect(await run(Response.json({ data: { albums: [] } }))).toMatchObject({
    ok: false,
    error: "JSON has no data.items list (top-level: data).",
  });
});

test("bad input is rejected before any request is made", async () => {
  let called = false;
  globalThis.fetch = (async () => {
    called = true;
    return Response.json({});
  }) as unknown as typeof fetch;
  try {
    const server = await app();
    for (const payload of [{}, { url: "ftp://mirror.test" }, { url: "http://" }]) {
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
