from pathlib import Path

BASE = Path(__file__).resolve().parent
p = BASE / "site/index.html"
s = p.read_text(encoding="utf-8")

marker = '''        window.plutoStartClient = function () {'''
readiness = '''        // The 1.12 client does not dispatch eaglercraftReady: it sizes its own
        // canvas once the renderer is live. That is the readiness signal here.
        var readyPoll = window.setInterval(function () {
            var c = document.querySelector("#game_frame canvas");
            if (c && c.width > 0 && c.height > 0) {
                window.clearInterval(readyPoll);
                if (window.plutoClient && window.plutoClient.onReady) {
                    window.plutoClient.onReady();
                }
                loadingScreen.classList.add("hidden");
                window.setTimeout(function () { loadingScreen.style.display = "none"; }, 500);
                // The 1.12 client draws its own title screen; the DOM banner
                // would sit on top of it, so it stays hidden.
                document.getElementById("title-overlay").style.display = "none";
            }
        }, 250);

        window.plutoStartClient = function () {'''
assert marker in s, "start marker missing"
s = s.replace(marker, readiness, 1)

# HUD without a bridge: still show the Pluto watermark + FPS readout.
old_hud = '''            function renderHud() {
                if (!hud) return;
                var show = inWorldHud();
                hud.style.display = show ? "block" : "none";
                if (!show) return;'''
new_hud = '''            function renderHud() {
                if (!hud) return;
                var g = game();
                if (!g) {
                    // No telemetry bridge (stock 1.12 bundle): show the FPS
                    // watermark only, never fake coordinates or world state.
                    var readyCanvas = document.querySelector("#game_frame canvas");
                    var live = !!(readyCanvas && readyCanvas.width > 0);
                    hud.style.display = live && (state.stats || state.coords) ? "block" : "none";
                    if (live) {
                        hudCoords.style.display = "none";
                        hudStats.style.display = state.stats ? "block" : "none";
                        if (state.stats) {
                            hudStats.innerHTML = '<div class="pluto-hud-watermark">PLUTO <span>CLIENT</span></div>'
                                + '<div class="pluto-hud-line"><b>' + fpsValue + '</b> FPS</div>';
                        }
                    }
                    return;
                }
                var show = inWorldHud();
                hud.style.display = show ? "block" : "none";
                if (!show) return;'''
assert old_hud in s, "hud block missing"
s = s.replace(old_hud, new_hud, 1)

p.write_text(s, encoding="utf-8")
print("readiness + bridge-less HUD added")
