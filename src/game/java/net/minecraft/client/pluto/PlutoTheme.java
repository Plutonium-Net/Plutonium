package net.minecraft.client.pluto;

/**
 * Title-screen theme. The page shell owns the setting (persisted in
 * localStorage) and the web bridge mirrors it here each tick; the desktop
 * build simply keeps the default.
 */
public final class PlutoTheme
{
    public static boolean dark = true;

    private PlutoTheme()
    {
    }
}
