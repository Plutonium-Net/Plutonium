package net.minecraft.client.pluto;

import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.Set;

/**
 * The client's own options. The page shell owns the same store and is the
 * source of truth: the web bridge copies its snapshot in every tick and pushes
 * changes back out, so the desktop build keeps the defaults and never writes
 * anything.
 *
 * <p>Snapshot format (page to game): a comma separated list of the enabled
 * module ids.</p>
 */
public final class PlutoClientSettings
{
    public static final String DARK_MODE = "darkMode";

    /** id, label, description. The Client Settings list is built from this. */
    private static final String[][] CATALOG = {
        { DARK_MODE, "Dark title theme", "Night main menu; off for the daylight artwork" }
    };

    public static final String[] IDS;

    private static final Map<String, Boolean> values = new LinkedHashMap<String, Boolean>();

    /** Receives the changes the player makes from the in-game screen. */
    public interface Sink
    {
        void setModule(String id, boolean value);
    }

    public static Sink sink = null;

    static
    {
        IDS = new String[CATALOG.length];

        for (int i = 0; i < CATALOG.length; ++i)
        {
            IDS[i] = CATALOG[i][0];
            values.put(CATALOG[i][0], Boolean.FALSE);
        }

        // The title artwork has always started dark.
        values.put(DARK_MODE, Boolean.TRUE);
    }

    private PlutoClientSettings()
    {
    }

    public static int size()
    {
        return CATALOG.length;
    }

    public static String idAt(int index)
    {
        return CATALOG[index][0];
    }

    public static String label(int index)
    {
        return CATALOG[index][1];
    }

    public static String description(int index)
    {
        return CATALOG[index][2];
    }

    public static boolean isEnabled(String id)
    {
        Boolean value = values.get(id);
        return value != null && value.booleanValue();
    }

    public static void setModule(String id, boolean value)
    {
        if (!values.containsKey(id))
        {
            return;
        }

        values.put(id, Boolean.valueOf(value));

        if (sink != null)
        {
            sink.setModule(id, value);
        }
    }

    public static void toggle(String id)
    {
        setModule(id, !isEnabled(id));
    }

    /** Reads the page's snapshot. Does not push back: the page is the source. */
    public static void apply(String snapshot)
    {
        if (snapshot == null)
        {
            return;
        }

        String text = snapshot.trim();

        if (text.isEmpty())
        {
            return;
        }

        // Older pages sent "1" / "0" for the theme alone.
        if (!text.startsWith("v2:"))
        {
            if (text.indexOf(',') < 0 && (text.length() == 1))
            {
                values.put(DARK_MODE, Boolean.valueOf(!"0".equals(text)));
                return;
            }
        }
        else
        {
            text = text.substring(3);

            // Older snapshots appended extra fields after a pipe.
            int pipe = text.indexOf('|');

            if (pipe >= 0)
            {
                text = text.substring(0, pipe);
            }
        }

        Set<String> on = new HashSet<String>();

        if (text.length() > 0)
        {
            for (String id : text.split(","))
            {
                on.add(id.trim());
            }
        }

        for (int i = 0; i < IDS.length; ++i)
        {
            values.put(IDS[i], Boolean.valueOf(on.contains(IDS[i])));
        }
    }
}
