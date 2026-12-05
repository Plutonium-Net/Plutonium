package net.minecraft.client.gui;

/**
 * Pluto Client: flat, CSS-like faces for the widgets that are not plain text
 * buttons - text entry fields, the skin/cape dropdowns and the small icon-only
 * buttons. Same palette and rounding as {@link PlutoButtonRenderer} so every
 * control on a screen reads as one family.
 */
public final class PlutoWidgetRenderer {

	private PlutoWidgetRenderer() {
	}

	/**
	 * Text entry box: an inset rounded box with a soft outline that lights up when
	 * the field has focus.
	 */
	public static void drawField(int x, int y, int width, int height, boolean focused, boolean enabled) {
		if (width <= 0 || height <= 0) {
			return;
		}

		int radius = Math.min(height / 2, 7);
		PlutoButtonRenderer.pill(x, y + 2, width, height, radius, 0x33000000, 0x33000000);

		int border = !enabled ? 0x26FFFFFF : (focused ? 0xA680B4FF : 0x38FFFFFF);
		PlutoButtonRenderer.pill(x, y, width, height, radius, border, border);

		int top = enabled ? (focused ? 0xF21B1E23 : 0xE0181A1E) : 0xD9131517;
		int bottom = enabled ? (focused ? 0xF216181C : 0xE0131518) : 0xD90F1113;
		PlutoButtonRenderer.pill(x + 1, y + 1, width - 2, height - 2, Math.max(1, radius - 1), top, bottom);
	}

	/** Closed dropdown: a field face with a chevron on the right edge. */
	public static void drawDropdown(int x, int y, int width, int height, boolean hovered, boolean open) {
		drawField(x, y, width, height, open, true);
		drawChevron(x + width - 10, y + height / 2, open,
				hovered || open ? 0xFFFFFFFF : 0xFFC9CFD8);
	}

	/** The panel that opens under a dropdown. */
	public static void drawListPanel(int x, int y, int width, int height) {
		if (width <= 0 || height <= 0) {
			return;
		}

		int radius = Math.min(6, Math.min(width / 2, height / 2));
		PlutoButtonRenderer.pill(x, y + 2, width, height, radius, 0x55000000, 0x55000000);
		PlutoButtonRenderer.pill(x, y, width, height, radius, 0x66FFFFFF, 0x40FFFFFF);
		PlutoButtonRenderer.pill(x + 1, y + 1, width - 2, height - 2, Math.max(1, radius - 1), 0xF21A1D21,
				0xF216191C);
	}

	/** One row of an open dropdown list. */
	public static void drawListRow(int x, int y, int width, int height, boolean selected, boolean hovered) {
		if (!selected && !hovered) {
			return;
		}

		int color = selected ? 0x5C7FB2FF : 0x2EFFFFFF;
		PlutoButtonRenderer.pill(x, y, width, height, Math.min(height / 2, 4), color, color);
	}

	/** Scroll thumb inside an open dropdown list. */
	public static void drawScrollThumb(int x, int y, int width, int height) {
		if (width <= 0 || height <= 0) {
			return;
		}

		PlutoButtonRenderer.pill(x, y, width, height, Math.min(width / 2, height / 2), 0xFF8A919B, 0xFF6E757F);
	}

	/** Small chevron; points down when closed and up when the list is open. */
	public static void drawChevron(int centerX, int centerY, boolean open, int color) {
		for (int i = 0; i < 4; ++i) {
			int y = open ? centerY - 2 + i : centerY + 1 - i;
			int half = 4 - i;
			Gui.drawRect(centerX - half, y, centerX + half, y + 1, color);
		}
	}

	/** Minimal globe glyph for the language button. */
	public static void drawGlobe(int centerX, int centerY, int color) {
		int r = 5;

		for (int dy = -r; dy <= r; ++dy) {
			int half = (int) Math.round(Math.sqrt((double) (r * r - dy * dy)));
			Gui.drawRect(centerX - half, centerY + dy, centerX - half + 1, centerY + dy + 1, color);
			Gui.drawRect(centerX + half, centerY + dy, centerX + half + 1, centerY + dy + 1, color);
		}

		Gui.drawRect(centerX, centerY - r, centerX + 1, centerY + r + 1, color);
		Gui.drawRect(centerX - r, centerY, centerX + r + 1, centerY + 1, color);
	}

	/** Minimal padlock glyph for the server lock button. */
	public static void drawLock(int centerX, int centerY, boolean locked, int color) {
		// body
		PlutoButtonRenderer.pill(centerX - 5, centerY - 1, 11, 8, 2, color, color);

		// shackle
		if (locked) {
			Gui.drawRect(centerX - 3, centerY - 6, centerX - 2, centerY - 2, color);
			Gui.drawRect(centerX + 3, centerY - 6, centerX + 4, centerY - 2, color);
			Gui.drawRect(centerX - 3, centerY - 7, centerX + 4, centerY - 6, color);
		} else {
			Gui.drawRect(centerX - 3, centerY - 6, centerX - 2, centerY - 2, color);
			Gui.drawRect(centerX - 3, centerY - 7, centerX + 2, centerY - 6, color);
			Gui.drawRect(centerX + 2, centerY - 9, centerX + 3, centerY - 6, color);
		}
	}
}
