from pathlib import Path

BASE = Path(__file__).resolve().parent
p = BASE / "site/index.html"
s = p.read_text(encoding="utf-8")

css_anchor = "        #pluto-hud {"
css = """        #pluto-title-logo {
            position: absolute;
            display: none;
            pointer-events: none;
            z-index: 4;
            filter: drop-shadow(0 8px 22px rgba(0, 0, 0, 0.6));
        }
        #pluto-hud {"""
assert css_anchor in s
s = s.replace(css_anchor, css, 1)

body_anchor = '    <div id="game_frame" tabindex="1"></div>'
body = '''    <div id="game_frame" tabindex="1"></div>
    <img id="pluto-title-logo" src="pluto-logo.png" alt="Minecraft Plutonium Edition">'''
assert body_anchor in s
s = s.replace(body_anchor, body, 1)

js_anchor = '            var hudCoords = document.getElementById("pluto-hud-coords");'
js = '''            var hudCoords = document.getElementById("pluto-hud-coords");
            var titleLogo = document.getElementById("pluto-title-logo");

            // The title artwork replaces the vanilla logo. It is positioned in
            // game GUI units, using the scaled resolution the bridge reports,
            // so it stays put when the window is resized.
            function updateTitleLogo() {
                if (!titleLogo) return;
                var g = game();
                var onTitle = !!(g && g.gui && g.screen && g.screen.indexOf("GuiMainMenu") !== -1);
                var canvas = document.querySelector("#game_frame canvas");
                if (!onTitle || !canvas) {
                    titleLogo.style.display = "none";
                    return;
                }
                var rect = canvas.getBoundingClientRect();
                var guiW = g.gui.w || 1;
                var guiH = g.gui.h || 1;
                var width = (196 / guiW) * rect.width;
                titleLogo.style.display = "block";
                titleLogo.style.width = width + "px";
                titleLogo.style.left = (rect.left + rect.width / 2 - width / 2) + "px";
                titleLogo.style.top = (rect.top + (26 / guiH) * rect.height) + "px";
            }'''
assert js_anchor in s
s = s.replace(js_anchor, js, 1)

call_anchor = '''                renderHud();
                window.requestAnimationFrame(frame);'''
call = '''                renderHud();
                updateTitleLogo();
                window.requestAnimationFrame(frame);'''
assert call_anchor in s
s = s.replace(call_anchor, call, 1)

p.write_text(s, encoding="utf-8")
print("title logo overlay wired")
