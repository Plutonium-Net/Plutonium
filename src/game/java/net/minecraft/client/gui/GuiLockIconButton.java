package net.minecraft.client.gui;

import net.minecraft.client.Minecraft;

public class GuiLockIconButton extends GuiButton {
	private boolean locked;

	public GuiLockIconButton(int p_i45538_1_, int p_i45538_2_, int p_i45538_3_) {
		super(p_i45538_1_, p_i45538_2_, p_i45538_3_, 20, 20, "");
	}

	public boolean isLocked() {
		return this.locked;
	}

	public void setLocked(boolean lockedIn) {
		this.locked = lockedIn;
	}

	public void func_191745_a(Minecraft mc, int mouseX, int mouseY, float partialTicks) {
		if (this.visible) {
			boolean flag = mouseX >= this.xPosition && mouseY >= this.yPosition
					&& mouseX < this.xPosition + this.width && mouseY < this.yPosition + this.height;
			PlutoButtonRenderer.draw(this.xPosition, this.yPosition, this.width, this.height,
					flag && this.enabled, this.enabled);
			PlutoWidgetRenderer.drawLock(this.xPosition + this.width / 2, this.yPosition + this.height / 2,
					this.locked, !this.enabled ? 0xFF868C95 : (flag ? 0xFFFFFFFF : 0xFFE1E5EB));
		}
	}
}
