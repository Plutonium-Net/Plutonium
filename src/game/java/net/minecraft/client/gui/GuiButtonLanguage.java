package net.minecraft.client.gui;

import net.lax1dude.eaglercraft.opengl.GlStateManager;
import net.minecraft.client.Minecraft;
import net.minecraft.util.ResourceLocation;

public class GuiButtonLanguage extends GuiButton {
	/** The speech-bubble globe from widgets.png, cut out with a clear background. */
	private static final ResourceLocation LANGUAGE_ICON = new ResourceLocation("textures/gui/pluto/language.png");

	public GuiButtonLanguage(int buttonID, int xPos, int yPos) {
		super(buttonID, xPos, yPos, 20, 20, "");
	}

	public void func_191745_a(Minecraft mc, int mouseX, int mouseY, float partialTicks) {
		if (!this.visible) {
			return;
		}

		// Same pill face as Options and Client Settings, then the icon where their
		// label would be. The icon keeps its own transparent surround, so the pill
		// shows through around the bubble.
		super.func_191745_a(mc, mouseX, mouseY, partialTicks);

		mc.getTextureManager().bindTexture(LANGUAGE_ICON);
		GlStateManager.enableBlend();
		GlStateManager.color(1.0F, 1.0F, 1.0F, 1.0F);
		// 256x256 sheet with the 20x20 icon in its top-left corner, i.e. the layout
		// drawTexturedModalRect expects.
		this.drawTexturedModalRect(this.xPosition, this.yPosition, 0, 0, 20, 20);
	}
}
