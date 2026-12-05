package net.minecraft.client.gui;

import java.util.ArrayList;
import java.util.List;

import net.minecraft.client.Minecraft;
import net.minecraft.client.pluto.PlutoClientSettings;

/**
 * The module list for the Client Settings screen: one row per module, plus a
 * header per section. Rows are drawn from the live store so a toggle is visible
 * immediately, including when the value came from the page menu or a cloud
 * restore.
 */
public class GuiClientModulesList extends GuiListExtended
{
	private final Minecraft mc;
	private final List<IGuiListEntry> rows = new ArrayList<IGuiListEntry>();

	public GuiClientModulesList(Minecraft mcIn, GuiClientSettings screen)
	{
		super(mcIn, screen.width, screen.height, 30, screen.height - 60, 26);
		this.mc = mcIn;

		String section = "";

		for (int i = 0; i < PlutoClientSettings.size(); ++i)
		{
			String id = PlutoClientSettings.idAt(i);
			String current = sectionOf(id);

			if (!current.equals(section))
			{
				section = current;
				this.rows.add(new HeaderEntry(current));
			}

			this.rows.add(new ModuleEntry(i));
		}
	}

	private static String sectionOf(String id)
	{
		if ("darkMode".equals(id))
		{
			return "Appearance";
		}

		return "Modules";
	}

	protected int getSize()
	{
		return this.rows.size();
	}

	public GuiListExtended.IGuiListEntry getListEntry(int index)
	{
		return this.rows.get(index);
	}

	protected int getScrollBarX()
	{
		return this.width / 2 + this.getListWidth() / 2 - 7;
	}

	public int getListWidth()
	{
		return Math.min(Math.max(220, this.width - 60), 320);
	}

	/** Section label, no toggle. */
	public class HeaderEntry implements GuiListExtended.IGuiListEntry
	{
		private final String label;

		public HeaderEntry(String label)
		{
			this.label = label;
		}

		public void func_192634_a(int slotIndex, int x, int y, int listWidth, int slotHeight, int mouseX,
				int mouseY, boolean isSelected, float partialTicks)
		{
			GuiClientModulesList.this.mc.fontRendererObj.drawString(this.label, x + 4, y + 13, 11184810);
		}

		public boolean mousePressed(int slotIndex, int mouseX, int mouseY, int mouseEvent, int relativeX,
				int relativeY)
		{
			return false;
		}

		public void mouseReleased(int slotIndex, int x, int y, int mouseEvent, int relativeX, int relativeY)
		{
		}

		public void func_192633_a(int slotIndex, int x, int y, float partialTicks)
		{
		}
	}

	/** One module: label on the left, ON/OFF on the right, whole row clickable. */
	public class ModuleEntry implements GuiListExtended.IGuiListEntry
	{
		private final int index;

		public ModuleEntry(int index)
		{
			this.index = index;
		}

		public void func_192634_a(int slotIndex, int x, int y, int listWidth, int slotHeight, int mouseX,
				int mouseY, boolean isSelected, float partialTicks)
		{
			FontRenderer font = GuiClientModulesList.this.mc.fontRendererObj;
			String id = PlutoClientSettings.idAt(this.index);
			boolean on = PlutoClientSettings.isEnabled(id);
			boolean hovered = mouseX >= x && mouseX <= x + listWidth && mouseY >= y && mouseY <= y + slotHeight;

			if (hovered)
			{
				Gui.drawRect(x, y, x + listWidth, y + slotHeight - 2, 0x30FFFFFF);
			}

			String value = on ? "ON" : "OFF";
			font.drawString(value, x + listWidth - 6 - font.getStringWidth(value), y + 5,
					on ? 5635925 : 11184810);
			font.drawString(font.trimStringToWidth(PlutoClientSettings.label(this.index), listWidth - 40), x + 4,
					y + 5, 16777215);
			String description = font.trimStringToWidth(PlutoClientSettings.description(this.index), listWidth - 12);
			font.drawString(description, x + 4, y + 15, 8421504);
		}

		public boolean mousePressed(int slotIndex, int mouseX, int mouseY, int mouseEvent, int relativeX,
				int relativeY)
		{
			PlutoClientSettings.toggle(PlutoClientSettings.idAt(this.index));
			return true;
		}

		public void mouseReleased(int slotIndex, int x, int y, int mouseEvent, int relativeX, int relativeY)
		{
		}

		public void func_192633_a(int slotIndex, int x, int y, float partialTicks)
		{
		}
	}
}
