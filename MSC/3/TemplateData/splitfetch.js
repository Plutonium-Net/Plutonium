(function () {
  // The data file is too big for one file on the host, so it is stored as
  // Build/game.data.part000 and .part001. Join the parts before the game reads them.
  var SPLIT = {
    "Build/game.data": { parts: 2, size: 187765844 }
  };

  var base = new URL(".", document.baseURI).href;
  var realFetch = window.fetch.bind(window);

  function splitKey(input) {
    var url = typeof input === "string" ? input : input instanceof URL ? input.href : input && input.url;
    if (!url) return null;
    var abs = new URL(url, document.baseURI).href.split(/[?#]/)[0];
    if (abs.indexOf(base) !== 0) return null;
    return decodeURIComponent(abs.slice(base.length));
  }

  function partUrl(path, index) {
    var n = String(index);
    while (n.length < 3) n = "0" + n;
    return base + path.split("/").map(encodeURIComponent).join("/") + ".part" + n;
  }

  function contentType(path) {
    if (/\.wasm$/.test(path)) return "application/wasm";
    if (/\.json$/.test(path)) return "application/json";
    return "application/octet-stream";
  }

  function headerOf(request, init, name) {
    var headers = (init && init.headers) || (request instanceof Request ? request.headers : null);
    if (!headers) return null;
    if (headers instanceof Headers) return headers.get(name);
    for (var key in headers) {
      if (key.toLowerCase() === name.toLowerCase()) return headers[key];
    }
    return null;
  }

  function joinParts(path, entry, request, init) {
    var method = ((init && init.method) || (request instanceof Request ? request.method : "GET")).toUpperCase();
    var signal = (init && init.signal) || (request instanceof Request ? request.signal : undefined);
    var headers = {};
    var since = headerOf(request, init, "If-Modified-Since");
    var etag = headerOf(request, init, "If-None-Match");
    if (since) headers["If-Modified-Since"] = since;
    if (etag) headers["If-None-Match"] = etag;

    return realFetch(partUrl(path, 0), {
      method: method === "HEAD" ? "HEAD" : "GET",
      headers: headers,
      signal: signal
    }).then(function (first) {
      var out = new Headers({
        "Content-Type": contentType(path),
        "Content-Length": String(entry.size)
      });
      ["Last-Modified", "ETag"].forEach(function (name) {
        var value = first.headers.get(name);
        if (value) out.set(name, value);
      });
      if (first.status === 304) {
        return new Response(null, { status: 304, statusText: "Not Modified", headers: out });
      }
      if (!first.ok) return first;
      if (method === "HEAD") return new Response(null, { status: 200, headers: out });

      var rest = [];
      for (var i = 1; i < entry.parts; i++) rest.push(realFetch(partUrl(path, i), { signal: signal }));
      return Promise.all([first].concat(rest)).then(function (responses) {
        for (var j = 0; j < responses.length; j++) {
          if (!responses[j].ok) return responses[j];
        }
        return Promise.all(responses.map(function (r) { return r.arrayBuffer(); })).then(function (buffers) {
          var body = new Blob(buffers, { type: contentType(path) });
          return new Response(body, { status: 200, statusText: "OK", headers: out });
        });
      });
    });
  }

  window.fetch = function (input, init) {
    var key = splitKey(input);
    var entry = key === null ? null : SPLIT[key];
    if (entry) return joinParts(key, entry, input, init);
    return realFetch(input, init);
  };
})();
