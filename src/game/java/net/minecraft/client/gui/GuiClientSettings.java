package net.minecraft.client.gui;

import java.io.IOException;

import net.minecraft.client.pluto.PlutoClientSettings;
import net.minecraft.client.pluto.PlutoSync;
import net.minecraft.client.resources.I18n;

/**
 * Pluto Client: the client's own options, kept separate from the vanilla
 * options screen. The page shell owns the same store, so a toggle here, the F6
 * menu and a cloud restore always agree.
 */
public class GuiClientSettings extends GuiScreen
{
	private final GuiScreen parent;
	private GuiClientModulesList list;
	private GuiButton uploadButton;
	private GuiButton downloadButton;

	public GuiClientSettings(GuiScreen parent)
	{
		this.parent = parent;
	}

	public void initGui()
	{
		this.buttonList.clear();
		this.list = new GuiClientModulesList(this.mc, this);

		int cx = this.width / 2;
		int buttonY = this.height - 46;

		this.uploadButton = new GuiButton(10, cx - 150, buttonY, 98, 20, "Upload");
		this.buttonList.add(this.uploadButton);
		this.downloadButton = new GuiButton(11, cx - 50, buttonY, 98, 20, "Download");
		this.buttonList.add(this.downloadButton);
		this.buttonList.add(new GuiButton(5, cx + 52, buttonY, 98, 20, I18n.format("gui.done")));

		refreshLabels();
	}

	private void refreshLabels()
	{
		boolean configured = PlutoSync.endpoint != null && !PlutoSync.endpoint.isEmpty();
		this.uploadButton.enabled = configured && !PlutoSync.busy;
		this.downloadButton.enabled = configured && !PlutoSync.busy;
	}

	private String statusLine()
	{
		String status = PlutoSync.status == null || PlutoSync.status.isEmpty() ? "Not synced yet" : PlutoSync.status;
		return status.length() > 56 ? status.substring(0, 56) + "..." : status;
	}

	public void drawScreen(int mouseX, int mouseY, float partialTicks)
	{
		this.drawDefaultBackground();
		this.drawCenteredString(this.fontRendererObj, "Client Settings", this.width / 2, 12, 16777215);
		refreshLabels();

		this.list.drawScreen(mouseX, mouseY, partialTicks);
		super.drawScreen(mouseX, mouseY, partialTicks);

		int color = PlutoSync.busy ? 14737632 : ("error".equals(PlutoSync.state) ? 16733525 : 8421504);
		this.drawCenteredString(this.fontRendererObj, statusLine(), this.width / 2, this.height - 20, color);
	}

	public void handleMouseInput() throws IOException
	{
		super.handleMouseInput();
		this.list.handleMouseInput();
	}

	protected void mouseClicked(int mouseX, int mouseY, int mouseButton) throws IOException
	{
		if (mouseButton == 0 && this.list.mouseClicked(mouseX, mouseY, mouseButton))
		{
			return;
		}

		super.mouseClicked(mouseX, mouseY, mouseButton);
	}

	protected void mouseReleased(int mouseX, int mouseY, int state)
	{
		if (state == 0 && this.list.mouseReleased(mouseX, mouseY, state))
		{
			return;
		}

		super.mouseReleased(mouseX, mouseY, state);
	}

	protected void keyTyped(char typedChar, int keyCode) throws IOException
	{
		// Escape returns to wherever this was opened from (the pause menu's
		// options, or the title screen) instead of dropping back into the world.
		if (keyCode == 1)
		{
			this.mc.displayGuiScreen(this.parent);
			return;
		}

		super.keyTyped(typedChar, keyCode);
	}

	protected void actionPerformed(GuiButton button) throws IOException
	{
		if (button.id == 5)
		{
			this.mc.displayGuiScreen(this.parent);
		}
		else if (button.id == 10)
		{
			PlutoSync.requestUpload();
		}
		else if (button.id == 11)
		{
			PlutoSync.requestDownload();
		}

		refreshLabels();
	}

	public void onGuiClosed()
	{
		PlutoClientSettings.setModule(PlutoClientSettings.DARK_MODE, PlutoClientSettings.isEnabled(PlutoClientSettings.DARK_MODE));
	}
}
