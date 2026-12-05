package net.minecraft.client.pluto;

/**
 * Shared hook the game calls once per client tick.
 *
 * <p>The game sources are compiled for both the desktop runtime and the TeaVM
 * web runtime, so this class must not reference any TeaVM types. The web
 * runtime installs a listener at startup ({@code PlutoBridge}); the desktop
 * build leaves it null and the call is a no-op.</p>
 */
public final class PlutoHook
{
    public interface Tick
    {
        void run();
    }

    public static Tick tick = null;

    /**
     * Asked for by the main menu when the player wants to leave the client.
     *
     * <p>The web runtime closes the client's tab in the page that embeds it;
     * the desktop build leaves it null and the request is a no-op.</p>
     */
    public static Tick back = null;

    private PlutoHook()
    {
    }

    public static void runTick()
    {
        Tick listener = tick;
        if (listener != null)
        {
            listener.run();
        }
    }

    public static void requestBack()
    {
        Tick listener = back;
        if (listener != null)
        {
            listener.run();
        }
    }
}
