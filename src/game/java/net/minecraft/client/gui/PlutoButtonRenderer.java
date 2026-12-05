package net.minecraft.client.gui;

import net.lax1dude.eaglercraft.opengl.GlStateManager;
import net.lax1dude.eaglercraft.opengl.RealOpenGLEnums;
import net.lax1dude.eaglercraft.opengl.WorldRenderer;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.renderer.vertex.DefaultVertexFormats;

/**
 * Pluto Client: one flat, CSS-like button face for every vanilla-style button.
 * Buttons are long pills instead of the noisy widgets.png frame: a rounded
 * outline, a soft drop shadow and a subtle top-to-bottom gradient on the front
 * face.
 */
public final class PlutoButtonRenderer {

	private PlutoButtonRenderer() {
	}

	/**
	 * Draws the button face. Text is drawn by the caller on top of it.
	 */
	public static void draw(int x, int y, int width, int height, boolean hovered, boolean enabled) {
		if (width <= 0 || height <= 0) {
			return;
		}

		int radius = height / 2;
		pill(x, y + 2, width, height, radius, 0x40000000, 0x40000000);

		int border = !enabled ? 0x30FFFFFF : (hovered ? 0x99FFFFFF : 0x4DFFFFFF);
		pill(x, y, width, height, radius, border, border);

		int top;
		int bottom;

		if (!enabled) {
			top = 0xD9222529;
			bottom = 0xD91B1E22;
		} else if (hovered) {
			top = 0xEB4A4F59;
			bottom = 0xEB3B3F47;
		} else {
			top = 0xEB34373E;
			bottom = 0xEB2A2D33;
		}

		pill(x + 1, y + 1, width - 2, height - 2, Math.max(1, radius - 1), top, bottom);
	}

	/**
	 * Draws the round handle of a slider.
	 */
	public static void drawKnob(int x, int y, int width, int height) {
		if (width <= 0 || height <= 0) {
			return;
		}

		int radius = height / 2;
		pill(x, y + 1, width, height, radius, 0x33000000, 0x33000000);
		pill(x, y, width, height, radius, 0xFFF4F6F9, 0xFFCBD0D8);
	}

	/**
	 * A rounded band built from one-pixel rows, so the caps stay crisp at any size
	 * and the face can fade from the top colour to the bottom colour.
	 */
	static void pill(int x, int y, int width, int height, int radius, int topColor, int bottomColor) {
		if (width <= 0 || height <= 0) {
			return;
		}

		float r = Math.min((float) radius, Math.min(width / 2.0F, height / 2.0F));
		float half = height / 2.0F;
		float straight = half - r;

		GlStateManager.enableBlend();
		GlStateManager.tryBlendFuncSeparate(RealOpenGLEnums.GL_SRC_ALPHA, RealOpenGLEnums.GL_ONE_MINUS_SRC_ALPHA,
				RealOpenGLEnums.GL_ONE, RealOpenGLEnums.GL_ZERO);
		GlStateManager.disableTexture2D();

		WorldRenderer buffer = Tessellator.getInstance().getBuffer();
		buffer.begin(7, DefaultVertexFormats.POSITION_COLOR);

		for (int i = 0; i < height; ++i) {
			float dy = Math.abs((float) i + 0.5F - half);
			float over = Math.max(0.0F, dy - straight);
			float inset = r - (float) Math.sqrt(Math.max(0.0F, r * r - over * over));
			float x0 = x + inset;
			float x1 = x + width - inset;

			if (x1 <= x0) {
				continue;
			}

			int color = mix(topColor, bottomColor, (float) i / (float) height);
			float cr = (float) (color >> 16 & 255) / 255.0F;
			float cg = (float) (color >> 8 & 255) / 255.0F;
			float cb = (float) (color & 255) / 255.0F;
			float ca = (float) (color >>> 24) / 255.0F;

			buffer.pos((double) x0, (double) (y + i + 1), 0.0D).color(cr, cg, cb, ca).endVertex();
			buffer.pos((double) x1, (double) (y + i + 1), 0.0D).color(cr, cg, cb, ca).endVertex();
			buffer.pos((double) x1, (double) (y + i), 0.0D).color(cr, cg, cb, ca).endVertex();
			buffer.pos((double) x0, (double) (y + i), 0.0D).color(cr, cg, cb, ca).endVertex();
		}

		Tessellator.getInstance().draw();
		GlStateManager.enableTexture2D();
		GlStateManager.color(1.0F, 1.0F, 1.0F, 1.0F);
	}

	private static int mix(int from, int to, float amount) {
		int a = (int) (((from >>> 24) & 255) * (1.0F - amount) + ((to >>> 24) & 255) * amount);
		int r = (int) (((from >> 16) & 255) * (1.0F - amount) + ((to >> 16) & 255) * amount);
		int g = (int) (((from >> 8) & 255) * (1.0F - amount) + ((to >> 8) & 255) * amount);
		int b = (int) ((from & 255) * (1.0F - amount) + (to & 255) * amount);
		return a << 24 | r << 16 | g << 8 | b;
	}
}
