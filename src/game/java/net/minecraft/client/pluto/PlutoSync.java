package net.minecraft.client.pluto;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.HashSet;
import java.util.List;
import java.util.Map;
import java.util.Set;

import net.lax1dude.eaglercraft.Base64;
import net.lax1dude.eaglercraft.profile.CustomSkin;
import net.lax1dude.eaglercraft.profile.DefaultSkins;
import net.lax1dude.eaglercraft.profile.EaglerProfile;
import net.lax1dude.eaglercraft.profile.SkinModel;
import net.minecraft.client.Minecraft;
import net.minecraft.client.multiplayer.ServerData;
import net.minecraft.client.multiplayer.ServerList;
import net.minecraft.client.settings.GameSettings;

/**
 * Pluto Client: collects everything worth carrying between machines into one
 * JSON document and applies the same document back.
 *
 * <p>Nothing here talks to the network. The page shell owns the endpoint (see
 * the PLUTO_SYNC block in index.html), asks for a document, POSTs it, and hands
 * a downloaded document back through {@link #apply(String)}. That keeps the
 * transport, URL and headers in one obvious place while the game side stays a
 * plain snapshot/restore.</p>
 */
public final class PlutoSync
{
    /** Bumped when the payload shape changes; receivers may ignore other versions. */
    public static final int PAYLOAD_VERSION = 1;

    /** Human readable line shown on the Client Settings screen. */
    public static String status = "Not synced yet";

    /** Configured endpoint, mirrored from the page so the screen can show it. */
    public static String endpoint = "";

    /** True while the page is uploading or downloading. */
    public static boolean busy = false;

    /** Last page-reported state ("idle", "pushing", "pulling", "ok", "error"). */
    public static String state = "idle";

    private static boolean dirty = false;
    private static long dirtyAt = 0L;
    private static boolean applying = false;

    private PlutoSync()
    {
    }

    /** Asks the page to upload the current snapshot (Client Settings button). */
    public static void requestUpload()
    {
        status = busy ? status : "Uploading...";
        PlutoSyncRequests.upload();
    }

    /** Asks the page to download and apply the cloud copy (Client Settings button). */
    public static void requestDownload()
    {
        status = busy ? status : "Downloading...";
        PlutoSyncRequests.download();
    }

    /** Set by the web runtime so the screen can ask for a sync. */
    public static Runnable uploadRequest = null;
    public static Runnable downloadRequest = null;

    private static final class PlutoSyncRequests
    {
        static void upload()
        {
            if (uploadRequest != null)
            {
                uploadRequest.run();
            }
        }

        static void download()
        {
            if (downloadRequest != null)
            {
                downloadRequest.run();
            }
        }
    }

    /** Marks the local state as changed so the page can push it after a pause. */
    public static void markDirty()
    {
        // Restoring the cloud copy saves the same files - don't bounce it back.
        if (applying)
        {
            return;
        }

        dirty = true;
        dirtyAt = System.currentTimeMillis();
    }

    /** True when changes have settled and an automatic upload is due. */
    public static boolean takeDirty()
    {
        if (dirty && System.currentTimeMillis() - dirtyAt > 2500L)
        {
            dirty = false;
            return true;
        }

        return false;
    }

    /** Builds the JSON document the endpoint receives. */
    public static String collect()
    {
        Minecraft mc = Minecraft.getMinecraft();
        StringBuilder sb = new StringBuilder(8192);

        sb.append("{\"version\":").append(PAYLOAD_VERSION);
        sb.append(",\"collectedAt\":").append(System.currentTimeMillis());

        appendProfile(sb);
        appendServers(sb);
        appendMinecraftSettings(sb, mc);
        appendClientSettings(sb);

        sb.append('}');
        return sb.toString();
    }

    private static void appendProfile(StringBuilder sb)
    {
        String custom = null;
        int presetId = EaglerProfile.presetSkinId;
        SkinModel model = DefaultSkins.getSkinFromId(Math.max(0, presetId)).model;

        if (presetId < 0 && EaglerProfile.customSkinId >= 0
                && EaglerProfile.customSkinId < EaglerProfile.customSkins.size())
        {
            CustomSkin skin = EaglerProfile.customSkins.get(EaglerProfile.customSkinId);
            custom = Base64.encodeBase64String(skin.texture);
            model = skin.model;
        }

        sb.append(",\"profile\":{\"username\":").append(PlutoJson.quote(EaglerProfile.getName()));
        sb.append(",\"skin\":{\"custom\":").append(custom == null ? "null" : PlutoJson.quote(custom));
        sb.append(",\"defaultId\":").append(presetId);
        sb.append(",\"model\":").append(PlutoJson.quote(model == null ? "STEVE" : model.name()));
        sb.append(",\"width\":64,\"height\":64,\"format\":\"argb8\"}}");
    }

    private static void appendServers(StringBuilder sb)
    {
        List<ServerData> servers = PlutoSyncAccess.userServers();
        Set<String> seen = new HashSet<String>();
        boolean first = true;

        sb.append(",\"servers\":[");

        for (int i = 0; i < servers.size(); ++i)
        {
            ServerData server = servers.get(i);
            String addr = server.serverIP;

            // A duplicated address is never intentional, and uploading it only
            // grows the list on every sync.
            if (addr == null || addr.isEmpty() || !seen.add(addr))
            {
                continue;
            }

            if (!first)
            {
                sb.append(',');
            }

            first = false;
            sb.append("{\"name\":").append(PlutoJson.quote(server.serverName));
            sb.append(",\"addr\":").append(PlutoJson.quote(addr)).append('}');
        }

        sb.append(']');
    }

    private static void appendMinecraftSettings(StringBuilder sb, Minecraft mc)
    {
        GameSettings settings = mc == null ? null : mc.gameSettings;
        byte[] raw = settings == null ? null : settings.writeOptions();
        sb.append(",\"minecraft\":{");

        if (raw != null)
        {
            String text = new String(raw, StandardCharsets.UTF_8);
            String[] lines = text.split("\n");
            boolean first = true;

            for (String line : lines)
            {
                int colon = line.indexOf(':');

                if (colon <= 0)
                {
                    continue;
                }

                String key = line.substring(0, colon).trim();
                String value = line.substring(colon + 1).trim();

                if (key.isEmpty() || "version".equals(key))
                {
                    continue;
                }

                if (!first)
                {
                    sb.append(',');
                }

                first = false;
                sb.append(PlutoJson.quote(key)).append(':').append(PlutoJson.quote(value));
            }
        }

        sb.append('}');
    }

    private static void appendClientSettings(StringBuilder sb)
    {
        sb.append(",\"client\":{");

        for (int i = 0; i < PlutoClientSettings.size(); ++i)
        {
            String id = PlutoClientSettings.idAt(i);

            if (i > 0)
            {
                sb.append(',');
            }

            sb.append(PlutoJson.quote(id)).append(':').append(PlutoClientSettings.isEnabled(id));
        }

        		sb.append('}');
    }

    /**
     * Applies a downloaded document. Returns a short report for the UI; both
     * the page and the Client Settings screen show it.
     */
    public static String apply(String json)
    {
        Object root = PlutoJson.parse(json);
        Map<String, Object> doc = PlutoJson.object(root);

        if (doc == null)
        {
            return "Download failed: not a JSON object";
        }

        applying = true;

        try
        {
            return applyDocument(doc);
        }
        finally
        {
            applying = false;
            dirty = false;
        }
    }

    private static String applyDocument(Map<String, Object> doc)
    {
        StringBuilder report = new StringBuilder();
        Minecraft mc = Minecraft.getMinecraft();

        boolean profileDone = applyProfile(PlutoJson.object(doc.get("profile")));
        if (profileDone)
        {
            report.append("profile, ");
        }

        int servers = applyServers(PlutoJson.array(doc.get("servers")));
        if (servers >= 0)
        {
            report.append(servers).append(" servers, ");
        }

        int settings = applyMinecraftSettings(mc, PlutoJson.object(doc.get("minecraft")));
        if (settings > 0)
        {
            report.append(settings).append(" settings, ");
        }

        boolean clientDone = applyClientSettings(PlutoJson.object(doc.get("client")));
        if (clientDone)
        {
            report.append("client options, ");
        }

        if (report.length() == 0)
        {
            return "Downloaded, nothing to apply";
        }

        report.setLength(report.length() - 2);
        status = "Applied " + report;
        return status;
    }

    private static boolean applyProfile(Map<String, Object> profile)
    {
        if (profile == null)
        {
            return false;
        }

        String username = PlutoJson.str(profile.get("username"), null);

        if (username != null && !username.isEmpty())
        {
            EaglerProfile.setName(username);
        }

        Map<String, Object> skin = PlutoJson.object(profile.get("skin"));

        if (skin != null)
        {
            String custom = PlutoJson.str(skin.get("custom"), null);

            if (custom != null && !custom.isEmpty())
            {
                byte[] texture = Base64.decodeBase64(custom);

                if (texture != null && texture.length == 16384)
                {
                    int index = findCustomSkin(texture);

                    if (index < 0)
                    {
                        index = EaglerProfile.addCustomSkin("Cloud", texture);
                    }

                    // Reusing the copy already on disk is what stops a new
                    // "Cloud (2)", "Cloud (3)"... appearing on every sync.
                    EaglerProfile.customSkinId = index;
                    EaglerProfile.presetSkinId = -1;
                }
            }
            else
            {
                int defaultId = PlutoJson.asInt(skin.get("defaultId"), -1);

                if (defaultId >= 0)
                {
                    EaglerProfile.presetSkinId = Math.min(defaultId, DefaultSkins.defaultSkinsMap.length - 1);
                    EaglerProfile.customSkinId = -1;
                }
            }
        }

        EaglerProfile.save();
        return true;
    }

    private static int applyServers(List<Object> servers)
    {
        if (servers == null)
        {
            return -1;
        }

        ServerList list = PlutoSyncAccess.serverList();

        if (list == null)
        {
            return -1;
        }

        // Build the replacement first and hand it over in one call: emptying
        // only the visible list left the old entries in the backing list, so
        // the next ping refresh merged them back and the list doubled on each
        // sync.
        List<ServerData> fresh = new ArrayList<ServerData>();
        Set<String> seen = new HashSet<String>();

        for (Object entry : servers)
        {
            Map<String, Object> server = PlutoJson.object(entry);

            if (server == null)
            {
                continue;
            }

            String addr = PlutoJson.str(server.get("addr"), "").trim();

            if (addr.isEmpty() || !seen.add(addr))
            {
                continue;
            }

            String name = PlutoJson.str(server.get("name"), addr).trim();
            fresh.add(new ServerData(name.isEmpty() ? addr : name, addr, false));
        }

        list.replaceUserServers(fresh);
        list.saveServerList();
        return fresh.size();
    }

    /** Index of an existing custom skin with these exact pixels, or -1. */
    private static int findCustomSkin(byte[] texture)
    {
        for (int i = 0; i < EaglerProfile.customSkins.size(); ++i)
        {
            byte[] existing = EaglerProfile.customSkins.get(i).texture;

            if (existing != null && existing.length == texture.length && Arrays.equals(existing, texture))
            {
                return i;
            }
        }

        return -1;
    }

    private static int applyMinecraftSettings(Minecraft mc, Map<String, Object> settings)
    {
        if (mc == null || mc.gameSettings == null || settings == null || settings.isEmpty())
        {
            return 0;
        }

        // Restore on top of the current options so a partial document (a
        // hand-written one, or an older payload) never resets everything.
        Map<String, String> merged = new java.util.LinkedHashMap<String, String>();
        byte[] current = mc.gameSettings.writeOptions();

        if (current != null)
        {
            for (String line : new String(current, StandardCharsets.UTF_8).split("\n"))
            {
                int colon = line.indexOf(':');

                if (colon > 0)
                {
                    merged.put(line.substring(0, colon).trim(), line.substring(colon + 1).trim());
                }
            }
        }

        int count = 0;

        for (Map.Entry<String, Object> entry : settings.entrySet())
        {
            String key = entry.getKey();

            if (key == null || "version".equals(key))
            {
                continue;
            }

            Object value = entry.getValue();
            String asText = value instanceof String ? (String) value
                    : value instanceof Boolean ? (((Boolean) value) ? "true" : "false")
                    : value instanceof Double ? formatNumber((Double) value) : null;

            if (asText == null || asText.indexOf('\n') >= 0 || asText.indexOf(':') >= 0)
            {
                continue;
            }

            merged.put(key, asText);
            ++count;
        }

        if (count > 0)
        {
            StringBuilder text = new StringBuilder("version:1343\n");

            for (Map.Entry<String, String> entry : merged.entrySet())
            {
                text.append(entry.getKey()).append(':').append(entry.getValue()).append('\n');
            }

            mc.gameSettings.loadOptions(text.toString().getBytes(StandardCharsets.UTF_8));
            mc.gameSettings.saveOptions();
        }

        return count;
    }

    private static String formatNumber(Double value)
    {
        double d = value;

        if (d == Math.floor(d) && !Double.isInfinite(d))
        {
            return Long.toString((long) d);
        }

        return Double.toString(d);
    }

    private static boolean applyClientSettings(Map<String, Object> client)
    {
        if (client == null)
        {
            return false;
        }

        for (int i = 0; i < PlutoClientSettings.size(); ++i)
        {
            String id = PlutoClientSettings.idAt(i);

            if (client.containsKey(id))
            {
                PlutoClientSettings.setModule(id, PlutoJson.asBool(client.get(id), PlutoClientSettings.isEnabled(id)));
            }
        }

        		return true;
    }

    /** Returns the server list holding the player's own entries. */
    static final class PlutoSyncAccess
    {
        static ServerList serverList()
        {
            return ServerList.getServerList();
        }

        static List<ServerData> userServers()
        {
            List<ServerData> out = new ArrayList<ServerData>();
            ServerList list = ServerList.getServerList();

            if (list == null)
            {
                return out;
            }

            for (int i = 0; i < list.countServers(); ++i)
            {
                ServerData server = list.getServerData(i);

                // The configured default servers are part of the client, not the
                // player's list: uploading them made every sync add them back as
                // user entries on top of the defaults.
                if (server != null && !server.isDefault && server.serverIP != null
                        && !server.serverIP.isEmpty())
                {
                    out.add(server);
                }
            }

            return out;
        }
    }
}
