/*
 * SoftAurora — the same WebGL aurora used on the About page, ported to plain
 * JavaScript for the static status page.
 *
 * Shader, uniforms, easing and resize logic are unchanged from the React Bits
 * implementation in the About branch (src/components/backgrounds/soft-aurora);
 * only the React wrapper is gone. Mounts on [data-soft-aurora] and takes the
 * same options the About page's Backdrop passes.
 */
(function () {
  "use strict";

  var MAX_PULSES = 4;

  var VERTEX =
    "#version 300 es\n" +
    "const vec2 corners[3] = vec2[3](vec2(-1.0, -1.0), vec2(3.0, -1.0), vec2(-1.0, 3.0));\n" +
    "void main() {\n" +
    "  gl_Position = vec4(corners[gl_VertexID], 0.0, 1.0);\n" +
    "}";

  var FRAGMENT =
    "#version 300 es\n" +
    "precision highp float;\n" +
    "uniform vec2 uResolution;\n" +
    "uniform float uFlow;\n" +
    "uniform float uHue;\n" +
    "uniform float uScale;\n" +
    "uniform float uBrightness;\n" +
    "uniform float uSaturation;\n" +
    "uniform vec3 uColor1;\n" +
    "uniform vec3 uColor2;\n" +
    "uniform float uNoiseFreq;\n" +
    "uniform float uNoiseAmp;\n" +
    "uniform float uBandHeight;\n" +
    "uniform float uBandSpread;\n" +
    "uniform float uOctaveDecay;\n" +
    "uniform float uLayerOffset;\n" +
    "uniform vec2 uShift;\n" +
    "uniform vec4 uCursor;\n" +
    "uniform vec4 uPulses[" + MAX_PULSES + "];\n" +
    "uniform float uSpectrum;\n" +
    "uniform float uTilt;\n" +
    "uniform vec3 uIntro;\n" +
    "uniform float uLightMode;\n" +
    "uniform float uOpacity;\n" +
    "out vec4 fragColor;\n" +
    "\n" +
    "#define TAU 6.28318\n" +
    "\n" +
    "vec3 gradientHash(vec3 p) {\n" +
    "  p = vec3(\n" +
    "    dot(p, vec3(127.1, 311.7, 234.6)),\n" +
    "    dot(p, vec3(269.5, 183.3, 198.3)),\n" +
    "    dot(p, vec3(169.5, 283.3, 156.9))\n" +
    "  );\n" +
    "  vec3 h = fract(sin(p) * 43758.5453123);\n" +
    "  float phi = acos(2.0 * h.x - 1.0);\n" +
    "  float theta = TAU * h.y;\n" +
    "  return vec3(cos(theta) * sin(phi), sin(theta) * cos(phi), cos(phi));\n" +
    "}\n" +
    "\n" +
    "float quinticSmooth(float t) {\n" +
    "  float t2 = t * t;\n" +
    "  float t3 = t * t2;\n" +
    "  return 6.0 * t3 * t2 - 15.0 * t2 * t2 + 10.0 * t3;\n" +
    "}\n" +
    "\n" +
    "vec3 cosineGradient(float t, vec3 a, vec3 b, vec3 c, vec3 d) {\n" +
    "  return a + b * cos(TAU * (c * t + d));\n" +
    "}\n" +
    "\n" +
    "float perlin3D(float amplitude, float frequency, float px, float py, float pz) {\n" +
    "  float x = px * frequency;\n" +
    "  float y = py * frequency;\n" +
    "\n" +
    "  float fx = floor(x);\n" +
    "  float fy = floor(y);\n" +
    "  float fz = floor(pz);\n" +
    "  float cx = ceil(x);\n" +
    "  float cy = ceil(y);\n" +
    "  float cz = ceil(pz);\n" +
    "\n" +
    "  vec3 g000 = gradientHash(vec3(fx, fy, fz));\n" +
    "  vec3 g100 = gradientHash(vec3(cx, fy, fz));\n" +
    "  vec3 g010 = gradientHash(vec3(fx, cy, fz));\n" +
    "  vec3 g110 = gradientHash(vec3(cx, cy, fz));\n" +
    "  vec3 g001 = gradientHash(vec3(fx, fy, cz));\n" +
    "  vec3 g101 = gradientHash(vec3(cx, fy, cz));\n" +
    "  vec3 g011 = gradientHash(vec3(fx, cy, cz));\n" +
    "  vec3 g111 = gradientHash(vec3(cx, cy, cz));\n" +
    "\n" +
    "  float d000 = dot(g000, vec3(x - fx, y - fy, pz - fz));\n" +
    "  float d100 = dot(g100, vec3(x - cx, y - fy, pz - fz));\n" +
    "  float d010 = dot(g010, vec3(x - fx, y - cy, pz - fz));\n" +
    "  float d110 = dot(g110, vec3(x - cx, y - cy, pz - fz));\n" +
    "  float d001 = dot(g001, vec3(x - fx, y - fy, pz - cz));\n" +
    "  float d101 = dot(g101, vec3(x - cx, y - fy, pz - cz));\n" +
    "  float d011 = dot(g011, vec3(x - fx, y - cy, pz - cz));\n" +
    "  float d111 = dot(g111, vec3(x - cx, y - cy, pz - cz));\n" +
    "\n" +
    "  float sx = quinticSmooth(x - fx);\n" +
    "  float sy = quinticSmooth(y - fy);\n" +
    "  float sz = quinticSmooth(pz - fz);\n" +
    "\n" +
    "  float lx00 = mix(d000, d100, sx);\n" +
    "  float lx10 = mix(d010, d110, sx);\n" +
    "  float lx01 = mix(d001, d101, sx);\n" +
    "  float lx11 = mix(d011, d111, sx);\n" +
    "\n" +
    "  float ly0 = mix(lx00, lx10, sy);\n" +
    "  float ly1 = mix(lx01, lx11, sy);\n" +
    "\n" +
    "  return amplitude * mix(ly0, ly1, sz);\n" +
    "}\n" +
    "\n" +
    "float auroraGlow(float t, vec2 uv, float bend) {\n" +
    "  float noiseVal = 0.0;\n" +
    "  float freq = uNoiseFreq;\n" +
    "  float amp = uNoiseAmp;\n" +
    "  vec2 samplePos = uv * uScale;\n" +
    "\n" +
    "  for (float i = 0.0; i < 3.0; i += 1.0) {\n" +
    "    noiseVal += perlin3D(amp, freq, samplePos.x, samplePos.y, t);\n" +
    "    amp *= uOctaveDecay;\n" +
    "    freq *= 2.0;\n" +
    "  }\n" +
    "\n" +
    "  float yBand = uv.y * 10.0 - (uBandHeight + bend) * 10.0;\n" +
    "  return 0.3 * max(exp(uBandSpread * (1.0 - 1.1 * uIntro.y * abs(noiseVal * uIntro.z + yBand))), 0.0);\n" +
    "}\n" +
    "\n" +
    "vec2 turn(vec2 p, vec2 center) {\n" +
    "  float c = cos(uTilt);\n" +
    "  float s = sin(uTilt);\n" +
    "  vec2 d = p - center;\n" +
    "  return center + vec2(c * d.x - s * d.y, s * d.x + c * d.y);\n" +
    "}\n" +
    "\n" +
    "void main() {\n" +
    "  vec2 uv = gl_FragCoord.xy / uResolution.xy;\n" +
    "  vec2 center = vec2(0.5 * uResolution.x / uResolution.y, 0.5);\n" +
    "  vec2 screen = turn(gl_FragCoord.xy / uResolution.y, center);\n" +
    "  vec2 cursor = turn(uCursor.xy, center);\n" +
    "  vec2 field = screen + uShift;\n" +
    "  float t = 0.4 * uFlow;\n" +
    "\n" +
    "  float reach = exp(-pow((screen.x - cursor.x) / 0.32, 2.0)) * uCursor.z;\n" +
    "  float gap = cursor.y + uShift.y - uBandHeight;\n" +
    "  float near = exp(-gap * gap / 0.16);\n" +
    "  float bend = reach * gap * near * 0.55;\n" +
    "\n" +
    "  float pulse = 0.0;\n" +
    "  for (int i = 0; i < " + MAX_PULSES + "; i++) {\n" +
    "    vec4 wave = uPulses[i];\n" +
    "    if (wave.z <= 0.0) continue;\n" +
    "    float x = (abs(screen.x - turn(wave.xy, center).x) - wave.w * 0.55) / (0.1 + wave.w * 0.06);\n" +
    "    pulse += wave.z * exp(-x * x);\n" +
    "  }\n" +
    "  float boost = (1.0 + reach * near * 0.25 + pulse * 0.65) * uIntro.x;\n" +
    "\n" +
    "  float glow1 = auroraGlow(t, field, bend) * boost;\n" +
    "  float glow2 = auroraGlow(t + uLayerOffset, field, bend) * boost;\n" +
    "  vec3 gradient1 = mix(vec3(1.0), cosineGradient(uv.x + uHue * 0.2, vec3(0.5), vec3(0.5), vec3(1.0), vec3(0.3, 0.20, 0.20)), uSpectrum);\n" +
    "  vec3 gradient2 = mix(vec3(1.0), cosineGradient(uv.x + uHue * 0.1, vec3(0.5), vec3(0.5), vec3(2.0, 1.0, 0.0), vec3(0.5, 0.20, 0.25)), uSpectrum);\n" +
    "\n" +
    "  vec3 col = 0.99 * glow1 * gradient1 * uColor1;\n" +
    "  col += 0.99 * glow2 * gradient2 * uColor2;\n" +
    "  col *= uBrightness;\n" +
    "  col = mix(vec3(dot(col, vec3(0.2126, 0.7152, 0.0722))), col, uSaturation);\n" +
    "\n" +
    "  float grain = (fract(52.9829189 * fract(dot(gl_FragCoord.xy, vec2(0.06711056, 0.00583715)))) - 0.5) / 255.0;\n" +
    "  if (uLightMode > 0.5) {\n" +
    "    float energy = max(col.r, max(col.g, col.b));\n" +
    "    vec3 hue = clamp(col / max(energy, 1e-4), 0.0, 1.0);\n" +
    "    vec3 average = (glow1 * uColor1 + glow2 * uColor2) / max(glow1 + glow2, 1e-4);\n" +
    "    float top = max(average.r, max(average.g, average.b));\n" +
    "    float spread = top - min(average.r, min(average.g, average.b));\n" +
    "    float core = smoothstep(0.55, 1.6, energy);\n" +
    "    float depth = 1.25 + 0.45 * core;\n" +
    "    vec3 tint = mix(average * 0.82, pow(average / max(top, 1e-4), vec3(depth + 0.6)), smoothstep(0.04, 0.2, spread));\n" +
    "    float vivid = smoothstep(0.12, 0.55, 1.0 - min(hue.r, min(hue.g, hue.b))) * smoothstep(0.04, 0.2, spread);\n" +
    "    vec3 ink = mix(tint, pow(hue, vec3(depth)), vivid) * mix(0.93, 0.8, core);\n" +
    "    float density = 0.88 * (1.0 - exp(-1.9 * pow(energy, 1.7)));\n" +
    "    density = clamp(density * uOpacity + grain, 0.0, 1.0);\n" +
    "    fragColor = vec4(ink * density, density);\n" +
    "  } else {\n" +
    "    float alpha = clamp(length(col), 0.0, 1.0);\n" +
    "    vec3 color = clamp(col, 0.0, 1.0);\n" +
    "    fragColor = vec4(clamp(color * alpha + grain, 0.0, alpha) * uOpacity, alpha * uOpacity);\n" +
    "  }\n" +
    "}\n";

  function clamp(value, min, max) {
    return Math.min(max, Math.max(min, value));
  }

  function parseColor(value) {
    var text = String(value || "").trim();
    var hex = /^#?([0-9a-f]{3}|[0-9a-f]{6})$/i.exec(text);
    if (hex) {
      var full = hex[1].length === 3 ? hex[1].replace(/./g, function (digit) { return digit + digit; }) : hex[1];
      return [0, 2, 4].map(function (index) { return parseInt(full.slice(index, index + 2), 16) / 255; });
    }
    var rgb = /^rgba?\(\s*([\d.]+)[\s,]+([\d.]+)[\s,]+([\d.]+)/i.exec(text);
    if (rgb) return [rgb[1], rgb[2], rgb[3]].map(function (channel) { return clamp(parseFloat(channel) / 255, 0, 1); });
    return null;
  }

  function compile(gl, type, source) {
    var shader = gl.createShader(type);
    if (!shader) return null;
    gl.shaderSource(shader, source);
    gl.compileShader(shader);
    if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
      console.error(gl.getShaderInfoLog(shader));
      gl.deleteShader(shader);
      return null;
    }
    return shader;
  }

  function link(gl) {
    var vertex = compile(gl, gl.VERTEX_SHADER, VERTEX);
    var fragment = compile(gl, gl.FRAGMENT_SHADER, FRAGMENT);
    var program = vertex && fragment ? gl.createProgram() : null;
    if (!vertex || !fragment || !program) {
      if (vertex) gl.deleteShader(vertex);
      if (fragment) gl.deleteShader(fragment);
      return null;
    }
    gl.attachShader(program, vertex);
    gl.attachShader(program, fragment);
    gl.linkProgram(program);
    gl.deleteShader(vertex);
    gl.deleteShader(fragment);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) {
      console.error(gl.getProgramInfoLog(program));
      gl.deleteProgram(program);
      return null;
    }
    var uniforms = {};
    var count = gl.getProgramParameter(program, gl.ACTIVE_UNIFORMS);
    for (var index = 0; index < count; index++) {
      var info = gl.getActiveUniform(program, index);
      if (info) uniforms[info.name.replace(/\[0\]$/, "")] = gl.getUniformLocation(program, info.name);
    }
    return { program: program, uniforms: uniforms };
  }

  function smoother(t) {
    var x = clamp(t, 0, 1);
    return x * x * x * (x * (x * 6 - 15) + 10);
  }

  function createSoftAurora(canvas, options) {
    var opts = options || {};
    var defaults = {
      speed: 0.6,
      scale: 1.5,
      brightness: 1.0,
      saturation: 1.0,
      color1: "#f7f7f7",
      color2: "#e100ff",
      noiseFrequency: 2.5,
      noiseAmplitude: 1.0,
      bandHeight: 0.5,
      bandSpread: 1.0,
      octaveDecay: 0.1,
      layerOffset: 0,
      colorSpeed: 1.0,
      spectrum: 1,
      tilt: 0,
      enableMouseInteraction: true,
      mouseInfluence: 0.25,
      clickPulse: true,
      intro: true,
      lightMode: false,
      opacity: 1
    };

    var settings = {
      speed: Math.max(0, opts.speed !== undefined ? opts.speed : defaults.speed),
      scale: Math.max(0.01, opts.scale !== undefined ? opts.scale : defaults.scale),
      brightness: Math.max(0, opts.brightness !== undefined ? opts.brightness : defaults.brightness),
      saturation: Math.max(0, opts.saturation !== undefined ? opts.saturation : defaults.saturation),
      color1: parseColor(opts.color1 || defaults.color1) || [0.969, 0.969, 0.969],
      color2: parseColor(opts.color2 || defaults.color2) || [0.882, 0, 1],
      noiseFrequency: Math.max(0.01, opts.noiseFrequency !== undefined ? opts.noiseFrequency : defaults.noiseFrequency),
      noiseAmplitude: Math.max(0, opts.noiseAmplitude !== undefined ? opts.noiseAmplitude : defaults.noiseAmplitude),
      bandHeight: opts.bandHeight !== undefined ? opts.bandHeight : defaults.bandHeight,
      bandSpread: Math.max(0, opts.bandSpread !== undefined ? opts.bandSpread : defaults.bandSpread),
      octaveDecay: Math.max(0, opts.octaveDecay !== undefined ? opts.octaveDecay : defaults.octaveDecay),
      layerOffset: opts.layerOffset !== undefined ? opts.layerOffset : defaults.layerOffset,
      colorSpeed: opts.colorSpeed !== undefined ? opts.colorSpeed : defaults.colorSpeed,
      spectrum: clamp(opts.spectrum !== undefined ? opts.spectrum : defaults.spectrum, 0, 1),
      tilt: (clamp(opts.tilt !== undefined ? opts.tilt : defaults.tilt, -90, 90) * Math.PI) / 180,
      mouse: opts.enableMouseInteraction !== undefined ? opts.enableMouseInteraction : defaults.enableMouseInteraction,
      influence: Math.max(0, opts.mouseInfluence !== undefined ? opts.mouseInfluence : defaults.mouseInfluence),
      clickPulse: opts.clickPulse !== undefined ? opts.clickPulse : defaults.clickPulse,
      intro: opts.intro !== undefined ? opts.intro : defaults.intro,
      light: opts.lightMode !== undefined ? opts.lightMode : defaults.lightMode,
      opacity: clamp(opts.opacity !== undefined ? opts.opacity : defaults.opacity, 0, 1)
    };

    var container = canvas.parentElement;
    if (!container) return function () {};

    var gl = canvas.getContext("webgl2", {
      alpha: true,
      premultipliedAlpha: true,
      antialias: false,
      depth: false,
      stencil: false,
      powerPreference: "high-performance"
    });
    var shader = gl ? link(gl) : null;
    if (!gl || !shader) return function () {};

    var reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    var vao = gl.createVertexArray();
    var size = { width: 1, height: 1 };
    var pointer = { x: 0.5, y: 0.5, inside: false };
    var mouse = { x: 0.5, y: 0.5, presence: 0 };
    var pulses = [];
    var pulseData = new Float32Array(MAX_PULSES * 4);
    var flow = 0;
    var hue = 0;
    var opening = settings.intro && !reduced ? 0 : 1;
    var raf = 0;
    var last = 0;
    var visible = true;
    var pageVisible = document.visibilityState !== "hidden";
    var lost = false;

    var resizePending = false;
    function applyResize() {
      var rect = container.getBoundingClientRect();
      var cssWidth = Math.max(1, rect.width);
      var cssHeight = Math.max(1, rect.height);
      var ratio = clamp(0.35 + 0.04 * settings.noiseFrequency * settings.scale, 0.5, 1);
      var width = Math.max(1, Math.round(cssWidth * ratio));
      var height = Math.max(1, Math.round(cssHeight * ratio));
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      size.width = cssWidth;
      size.height = cssHeight;
    }

    function frame(now) {
      raf = 0;
      if (resizePending) {
        resizePending = false;
        applyResize();
      }
      if (lost) return;
      var dt = clamp((now - last) / 1000 || 0, 0, 0.05);
      last = Math.max(last, now);
      var pace = reduced ? 0.35 : 1;
      flow += dt * settings.speed * pace;
      hue += dt * settings.speed * settings.colorSpeed * pace;
      if (opening < 1) opening = Math.min(1, opening + dt / 2);

      var tracking = settings.mouse && pointer.inside;
      var follow = 1 - Math.exp(-dt / 0.325);
      mouse.x += ((tracking ? pointer.x : 0.5) - mouse.x) * follow;
      mouse.y += ((tracking ? pointer.y : 0.5) - mouse.y) * follow;
      mouse.presence += ((tracking ? 1 : 0) - mouse.presence) * (1 - Math.exp(-dt / (tracking ? 0.45 : 0.8)));

      for (var index = pulses.length - 1; index >= 0; index--) {
        pulses[index].age += dt;
        if (pulses[index].age >= 2.6) pulses.splice(index, 1);
      }
      pulseData.fill(0);
      pulses.forEach(function (pulse, pulseIndex) {
        pulseData[pulseIndex * 4] = pulse.x;
        pulseData[pulseIndex * 4 + 1] = pulse.y;
        pulseData[pulseIndex * 4 + 2] = smoother(pulse.age / 0.18) * (1 - smoother((pulse.age - 0.18) / 2.42));
        pulseData[pulseIndex * 4 + 3] = pulse.age;
      });

      var eased = 1 - Math.pow(1 - opening, 3);
      var aspect = size.width / size.height;
      var strength = Math.min(1, settings.influence * 4) * mouse.presence;
      gl.viewport(0, 0, canvas.width, canvas.height);
      gl.clearColor(0, 0, 0, 0);
      gl.clear(gl.COLOR_BUFFER_BIT);
      gl.useProgram(shader.program);
      gl.bindVertexArray(vao);
      var u = shader.uniforms;
      gl.uniform2f(u.uResolution, canvas.width, canvas.height);
      gl.uniform1f(u.uFlow, flow);
      gl.uniform1f(u.uHue, hue);
      gl.uniform1f(u.uScale, settings.scale);
      gl.uniform1f(u.uBrightness, settings.brightness);
      gl.uniform1f(u.uSaturation, settings.saturation);
      gl.uniform3f(u.uColor1, settings.color1[0], settings.color1[1], settings.color1[2]);
      gl.uniform3f(u.uColor2, settings.color2[0], settings.color2[1], settings.color2[2]);
      gl.uniform1f(u.uNoiseFreq, settings.noiseFrequency);
      gl.uniform1f(u.uNoiseAmp, settings.noiseAmplitude);
      gl.uniform1f(u.uBandHeight, settings.bandHeight);
      gl.uniform1f(u.uBandSpread, settings.bandSpread);
      gl.uniform1f(u.uOctaveDecay, settings.octaveDecay);
      gl.uniform1f(u.uLayerOffset, settings.layerOffset);
      gl.uniform2f(
        u.uShift,
        (mouse.x - 0.5) * settings.influence * (settings.mouse ? 1 : 0),
        (mouse.y - 0.5) * settings.influence * (settings.mouse ? 1 : 0)
      );
      gl.uniform4f(u.uCursor, mouse.x * aspect, mouse.y, strength, 0);
      gl.uniform4fv(u.uPulses, pulseData);
      gl.uniform1f(u.uSpectrum, settings.spectrum);
      gl.uniform1f(u.uTilt, settings.tilt);
      gl.uniform3f(u.uIntro, smoother(opening / 0.7), 1 + 3 * (1 - eased) * (1 - eased), 0.25 + 0.75 * eased);
      gl.uniform1f(u.uLightMode, settings.light ? 1 : 0);
      gl.uniform1f(u.uOpacity, settings.opacity);
      gl.drawArrays(gl.TRIANGLES, 0, 3);

      var settling =
        Math.abs(mouse.x - (tracking ? pointer.x : 0.5)) > 1e-4 ||
        Math.abs(mouse.y - (tracking ? pointer.y : 0.5)) > 1e-4 ||
        Math.abs((tracking ? 1 : 0) - mouse.presence) > 1e-3 ||
        pulses.length > 0;
      var busy = settings.speed > 0 || opening < 1 || settling;
      if (busy && visible && pageVisible) raf = requestAnimationFrame(frame);
    }

    function wake() {
      if (raf || lost || !visible || !pageVisible) return;
      last = performance.now();
      raf = requestAnimationFrame(frame);
    }

    function resize() {
      resizePending = true;
      wake();
    }

    function locate(event) {
      var rect = container.getBoundingClientRect();
      return {
        x: (event.clientX - rect.left) / Math.max(1, rect.width),
        y: 1 - (event.clientY - rect.top) / Math.max(1, rect.height),
        inside:
          event.clientX >= rect.left &&
          event.clientX <= rect.right &&
          event.clientY >= rect.top &&
          event.clientY <= rect.bottom
      };
    }

    function onPointerMove(event) {
      var spot = locate(event);
      pointer.x = spot.x;
      pointer.y = spot.y;
      pointer.inside = spot.inside;
      wake();
    }
    function onPointerDown(event) {
      var spot = locate(event);
      if (!spot.inside || !settings.clickPulse || reduced) return;
      pulses.push({ x: spot.x * (size.width / size.height), y: spot.y, age: 0 });
      if (pulses.length > MAX_PULSES) pulses.shift();
      wake();
    }
    function onLeave() {
      pointer.inside = false;
      wake();
    }
    function onPointerUp(event) {
      if (event.pointerType !== "mouse") onLeave();
    }

    window.addEventListener("pointermove", onPointerMove, { passive: true });
    window.addEventListener("pointerdown", onPointerDown, { passive: true });
    window.addEventListener("pointerup", onPointerUp, { passive: true });
    window.addEventListener("pointercancel", onPointerUp, { passive: true });
    document.documentElement.addEventListener("pointerleave", onLeave);

    function onLost(event) {
      event.preventDefault();
      lost = true;
      cancelAnimationFrame(raf);
      raf = 0;
    }
    canvas.addEventListener("webglcontextlost", onLost);

    var resizeObserver = new ResizeObserver(function () {
      resize();
      wake();
    });
    resizeObserver.observe(container);

    var intersection = new IntersectionObserver(function (entries) {
      visible = entries.some(function (entry) { return entry.isIntersecting; });
      wake();
    });
    intersection.observe(container);

    function onVisibility() {
      pageVisible = document.visibilityState !== "hidden";
      wake();
    }
    document.addEventListener("visibilitychange", onVisibility);

    resize();
    wake();

    return function destroy() {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      intersection.disconnect();
      window.removeEventListener("pointermove", onPointerMove);
      window.removeEventListener("pointerdown", onPointerDown);
      window.removeEventListener("pointerup", onPointerUp);
      window.removeEventListener("pointercancel", onPointerUp);
      document.documentElement.removeEventListener("pointerleave", onLeave);
      document.removeEventListener("visibilitychange", onVisibility);
      canvas.removeEventListener("webglcontextlost", onLost);
      if (!gl.isContextLost()) {
        gl.deleteVertexArray(vao);
        gl.deleteProgram(shader.program);
      }
    };
  }

  function mount() {
    var canvases = document.querySelectorAll("[data-soft-aurora] canvas, canvas[data-soft-aurora]");
    Array.prototype.forEach.call(canvases, function (canvas) {
      // Same props the About page's Backdrop passes to SoftAurora.
      createSoftAurora(canvas, {
        speed: 0.6,
        scale: 1.5,
        brightness: 0.7,
        saturation: 1.6,
        color1: "#ffffff",
        color2: "#ffffff",
        bandHeight: 0.5,
        bandSpread: 0.75,
        enableMouseInteraction: false,
        mouseInfluence: 0.25
      });
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", mount);
  } else {
    mount();
  }

  window.SoftAurora = { create: createSoftAurora };
})();
