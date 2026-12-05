package net.lax1dude.eaglercraft;

import net.minecraft.client.Minecraft;
import net.minecraft.client.gui.ScaledResolution;
import net.minecraft.client.pluto.PlutoClientSettings;
import net.minecraft.client.pluto.PlutoHook;
import net.minecraft.client.pluto.PlutoSync;
import net.minecraft.entity.player.EntityPlayer;
import net.minecraft.item.Item;
import net.minecraft.item.ItemStack;
import org.teavm.jso.JSBody;

/**
 * Publishes the live client state to the page and consumes the Pluto menu's
 * requests. The game runs on the main thread in the web build, so plain
 * {@code window} globals are the channel: the DOM shell reads
 * {@code window.__eaglercraftGame} and writes the three request globals.
 */
public final class PlutoBridge implements PlutoHook.Tick
{
    private static final PlutoBridge INSTANCE = new PlutoBridge();
    private static long tickCount = 0L;

    public static void install()
    {
        PlutoHook.tick = INSTANCE;
        // "Back to Plutonium" on the main menu: the page owns the tab, so it
        // closes it when the client says the player wants out.
        PlutoHook.back = new PlutoHook.Tick()
        {
            public void run()
            {
                postBackRequest();
            }
        };
        PlutoSync.uploadRequest = new Runnable()
        {
            public void run()
            {
                syncRequest("upload");
            }
        };
        PlutoSync.downloadRequest = new Runnable()
        {
            public void run()
            {
                syncRequest("download");
            }
        };
        // The in-game Client Settings screen edits the page's store through this.
        PlutoClientSettings.sink = new PlutoClientSettings.Sink()
        {
            public void setModule(String id, boolean value)
            {
                // One string, not (String, int): TeaVM mangles the second
                // primitive argument of a multi-param JSBody, which used to
                // hand the page an object and force every toggle off.
                pushClientSettingPayload(id + "=" + (value ? "1" : "0"));
            }
        };
    }

    @JSBody(params = { "json" }, script =
            "if (typeof window !== 'undefined') {"
            + " window.__eaglercraftGame = JSON.parse(json);"
            + " window.__eaglercraftGame.setHotbarSlot = function(s, i, c) {"
            + "  window.__plutoHotbarSlot = s; window.__plutoHotbarId = i; window.__plutoHotbarCount = c; };"
            + "}")
    private static native void push(String json);

    @JSBody(script =
            "if (typeof window === 'undefined' || !window.parent || window.parent === window) return;"
            + " try { window.parent.postMessage({ type: 'pluto:back-to-plutonium' }, '*'); } catch (e) {}")
    private static native void postBackRequest();

    @JSBody(script = "var s = window.__plutoHotbarSlot; if (typeof s === 'number') { window.__plutoHotbarSlot = undefined; return s; } return -2;")
    private static native int takeHotbarSlot();

    @JSBody(script = "return (typeof window.__plutoTheme === 'string') ? window.__plutoTheme : 'dark';")
    private static native String themeName();

    @JSBody(script = "var c = window.__plutoClientSettings; return (c && typeof c.snapshot === 'function') ? c.snapshot() : '';")
    private static native String clientSettingsSnapshot();

    // Single string parameter on purpose - see the sink above.
    @JSBody(params = { "payload" }, script =
            "var c = window.__plutoClientSettings; if (!c) return;"
            + " var i = payload.indexOf('='); if (i < 0) return;"
            + " var id = payload.substring(0, i); var raw = payload.substring(i + 1);"
            + " if (typeof c.setModule === 'function') c.setModule(id, raw === '1' ? 1 : 0);")
    private static native void pushClientSettingPayload(String payload);

    @JSBody(script = "var s = window.__plutoSyncState; return s ? String(s.cmd || '') : '';")
    private static native String syncCmd();

    @JSBody(script = "var s = window.__plutoSyncState; if (s) s.cmd = '';")
    private static native void syncClearCmd();

    @JSBody(params = { "json" }, script = "var s = window.__plutoSyncState; if (s) s.out = json;")
    private static native void syncPublish(String json);

    @JSBody(script = "var s = window.__plutoSyncState; if (!s) return ''; var v = String(s.input || ''); s.input = ''; return v;")
    private static native String syncTakeInput();

    @JSBody(params = { "msg" }, script =
            "var s = window.__plutoSyncState; if (!s) return; s.status = msg;"
            + " s.mode = (msg.indexOf('failed') >= 0 || msg.indexOf('not a JSON') >= 0) ? 'error' : 'ok';")
    private static native void syncSetStatus(String msg);

    @JSBody(params = { "cmd" }, script = "var s = window.__plutoSyncState; if (s && !s.cmd) s.cmd = cmd;")
    private static native void syncRequest(String cmd);

    @JSBody(script =
            "var s = window.__plutoSyncState; if (!s) return '';"
            + " return [String(s.endpoint || ''), String(s.mode || 'idle'), String(s.status || '')].join('\\u0001');")
    private static native String syncInfo();

    @JSBody(script = "var v = window.__plutoHotbarId; window.__plutoHotbarId = undefined; return (typeof v === 'number') ? v : -1;")
    private static native int takeHotbarId();

    @JSBody(script = "var v = window.__plutoHotbarCount; window.__plutoHotbarCount = undefined; return (typeof v === 'number') ? v : 1;")
    private static native int takeHotbarCount();

    @Override
    public void run()
    {
        Minecraft mc = Minecraft.getMinecraft();
        if (mc == null)
        {
            return;
        }

        ++tickCount;

        net.minecraft.client.pluto.PlutoTheme.dark = !"light".equalsIgnoreCase(themeName());
        PlutoClientSettings.apply(clientSettingsSnapshot());

        runSync();

        int slot = takeHotbarSlot();
        if (slot >= 0 && slot < 9 && mc.player != null)
        {
            int id = takeHotbarId();
            int count = takeHotbarCount();
            Item item = Item.getItemById(id);
            if (item != null)
            {
                mc.player.inventory.setInventorySlotContents(slot, new ItemStack(item, count));
            }
        }

        push(serialize(mc));
    }

    /**
     * Cloud sync handshake. The page owns the HTTP call; the game only builds
     * the document it asks for and applies whatever comes back.
     */
    private static void runSync()
    {
        String info = syncInfo();

        if (info != null && info.length() > 0)
        {
            String[] parts = info.split("\u0001", -1);
            PlutoSync.endpoint = parts.length > 0 ? parts[0] : "";
            PlutoSync.state = parts.length > 1 ? parts[1] : "idle";
            PlutoSync.status = parts.length > 2 ? parts[2] : "Not synced yet";
            PlutoSync.busy = "pushing".equals(PlutoSync.state) || "pulling".equals(PlutoSync.state);
        }

        String cmd = syncCmd();

        if (cmd != null && cmd.length() > 0)
        {
            if ("collect".equals(cmd))
            {
                syncClearCmd();
                syncPublish(PlutoSync.collect());
            }
            else if ("apply".equals(cmd))
            {
                syncClearCmd();
                syncSetStatus(PlutoSync.apply(syncTakeInput()));
            }
        }

        if (PlutoSync.takeDirty())
        {
            syncRequest("upload-auto");
        }
    }

    private static String serialize(Minecraft mc)
    {
        StringBuilder sb = new StringBuilder(320);
        boolean inWorld = mc.world != null && mc.player != null;
        String screen = mc.currentScreen == null
                ? (inWorld ? "in-game" : "none")
                : mc.currentScreen.getClass().getName();

        sb.append("{\"inWorld\":").append(inWorld);
        sb.append(",\"screen\":\"").append(screen).append('"');
        sb.append(",\"ticks\":").append(tickCount);

        EntityPlayer player = mc.player;
        if (player != null)
        {
            sb.append(",\"gameplay\":{\"creative\":").append(player.capabilities.isCreativeMode);
            sb.append(",\"player\":{\"x\":").append(round(player.posX));
            sb.append(",\"y\":").append(round(player.posY));
            sb.append(",\"z\":").append(round(player.posZ));
            sb.append(",\"yaw\":").append(round(player.rotationYaw));
            sb.append(",\"pitch\":").append(round(player.rotationPitch));
            sb.append(",\"onGround\":").append(player.onGround);
            sb.append(",\"flying\":").append(player.capabilities.isFlying);
            sb.append("}}");
        }
        else
        {
            sb.append(",\"gameplay\":null");
        }

        ScaledResolution scaled = new ScaledResolution(mc);
        sb.append(",\"gui\":{\"w\":").append(scaled.getScaledWidth());
        sb.append(",\"h\":").append(scaled.getScaledHeight()).append('}');

        sb.append('}');
        return sb.toString();
    }

    private static String round(double value)
    {
        return Double.toString(Math.round(value * 10.0D) / 10.0D);
    }
}
