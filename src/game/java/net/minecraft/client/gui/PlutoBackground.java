package net.minecraft.client.gui;

import net.lax1dude.eaglercraft.internal.IFramebufferGL;
import net.lax1dude.eaglercraft.internal.PlatformOpenGL;
import net.lax1dude.eaglercraft.internal.buffer.ByteBuffer;
import net.minecraft.client.Minecraft;
import net.minecraft.client.pluto.PlutoTheme;
import net.lax1dude.eaglercraft.opengl.EaglercraftGPU;
import net.lax1dude.eaglercraft.opengl.GlStateManager;
import net.lax1dude.eaglercraft.opengl.RealOpenGLEnums;
import net.lax1dude.eaglercraft.opengl.WorldRenderer;
import net.minecraft.client.renderer.Tessellator;
import net.minecraft.client.renderer.vertex.DefaultVertexFormats;
import net.minecraft.util.ResourceLocation;

/**
 * Draws the active Pluto theme artwork to fill a screen, cropped to cover so
 * it never stretches. Used by the title screen and by every menu that would
 * otherwise tile the vanilla dirt background.
 */
public final class PlutoBackground
{
    private static final ResourceLocation DARK = new ResourceLocation("textures/gui/title/pluto_dark.png");
    private static final ResourceLocation LIGHT = new ResourceLocation("textures/gui/title/pluto_light.png");
    private static final int IMAGE_WIDTH = 1600;
    private static final int IMAGE_HEIGHT = 900;

    private static final int GL_FRAMEBUFFER = 0x8D40;
    private static final int GL_COLOR_ATTACHMENT0 = 0x8CE0;

    private PlutoBackground()
    {
    }

    public static void render(int width, int height)
    {
        Minecraft.getMinecraft().getTextureManager().bindTexture(PlutoTheme.dark ? DARK : LIGHT);
        GlStateManager.color(1.0F, 1.0F, 1.0F, 1.0F);
        // Keep the artwork out of the depth buffer: list rows, icons and text all
        // draw at z=0, and sharing that plane made them flicker.
        GlStateManager.disableDepth();
        GlStateManager.depthMask(false);
        float scale = Math.max((float) width / (float) IMAGE_WIDTH, (float) height / (float) IMAGE_HEIGHT);
        int drawWidth = (int) Math.ceil((double) ((float) IMAGE_WIDTH * scale));
        int drawHeight = (int) Math.ceil((double) ((float) IMAGE_HEIGHT * scale));
        Gui.drawScaledCustomSizeModalRect((width - drawWidth) / 2, (height - drawHeight) / 2, 0.0F, 0.0F,
                IMAGE_WIDTH, IMAGE_HEIGHT, drawWidth, drawHeight, (float) IMAGE_WIDTH, (float) IMAGE_HEIGHT);
        GlStateManager.depthMask(true);
        // Depth stays disabled afterwards, as vanilla GUI drawing expects: text and
        // list rows all sit at z=0 and z-fight if the test is left on.
    }

    /** Blur radius of the frosted menu bars, in GUI pixels. */
    private static final int BLUR_RADIUS = 20;
    /** Deepest downsample chain, in halvings; 6 means the strip is 64x smaller. */
    private static final int MAX_CHAIN = 6;

    /** Full-resolution capture of the strip behind the band. */
    private static int captureTexture = -1;
    private static int captureWidth = -1;
    private static int captureHeight = -1;

    /** Half, quarter, eighth... copies of that capture. */
    private static int[] chainTextures;
    private static int[] chainWidths;
    private static int[] chainHeights;
    private static int chainLevels = -1;
    private static int chainBaseWidth = -1;
    private static int chainBaseHeight = -1;

    private static IFramebufferGL blurFramebuffer;

    /**
     * Frosted header band: everything already drawn behind the top of the
     * screen, blurred, from y = 0 down to {@code bandBottom}.
     */
    public static void renderTopBand(int width, int height, int bandBottom)
    {
        blurredBand(width, height, 0, bandBottom);
    }

    /**
     * Frosted footer band: everything already drawn behind the bottom of the
     * screen, blurred, from {@code bandTop} down to the bottom edge.
     *
     * @param bandTop screen y where the band begins (content is drawn above it)
     */
    public static void renderBottomBand(int width, int height, int bandTop)
    {
        blurredBand(width, height, bandTop, height);
    }

    /**
     * Frosts a strip with the usual downsample/upsample blur: the captured
     * strip is drawn into a framebuffer that is half its size, then a quarter,
     * and so on, and the deepest copy is drawn back over the bar with bilinear
     * filtering.
     *
     * <p>Every halving step averages 2x2 texels, so a chain of them is a box
     * filter of the whole chain width, and magnifying the tiny result ramps
     * between those averages. That is what makes it smooth: the bar is built
     * from averages of blocks, never from shifted copies of itself, so there is
     * nothing left to show up as repeats or bands.
     */
    private static void blurredBand(int width, int height, int y0, int y1)
    {
        if (width <= 0 || height <= 0 || y0 < 0 || y1 <= y0)
        {
            return;
        }

        Minecraft mc = Minecraft.getMinecraft();
        int fbWidth = mc.displayWidth;
        int fbHeight = mc.displayHeight;

        if (fbWidth <= 0 || fbHeight <= 0)
        {
            return;
        }

        float factor = (float) fbHeight / (float) height;

        // Capture the strip plus a margin so the blur has real neighbours to
        // average in at the band's own edges.
        int margin = BLUR_RADIUS * 3;
        int copyTop = Math.max(0, y0 - margin);
        int copyBottom = Math.min(height, y1 + margin);

        if (copyBottom <= copyTop)
        {
            return;
        }

        int texWidth = fbWidth;
        int texHeight = Math.max(1, Math.round((float) (copyBottom - copyTop) * factor));
        // Framebuffer rows count up from the bottom, screen rows from the top.
        int sourceY = fbHeight - Math.round((float) copyBottom * factor);

        if (sourceY < 0)
        {
            sourceY = 0;
        }

        if (sourceY + texHeight > fbHeight)
        {
            texHeight = fbHeight - sourceY;
        }

        if (texHeight <= 0)
        {
            return;
        }

        // Aim for a texel about half the blur radius across, so the averaging
        // blocks and the magnification together cover the radius.
        int target = Math.max(2, Math.round((float) BLUR_RADIUS * factor * 0.5F));
        int levels = 1;

        while (levels < MAX_CHAIN && (1 << levels) < target && (texHeight >> (levels + 1)) >= 2)
        {
            ++levels;
        }

        ensureBuffers(texWidth, texHeight, levels);

        GlStateManager.bindTexture(captureTexture);
        EaglercraftGPU.glCopyTexSubImage2D(RealOpenGLEnums.GL_TEXTURE_2D, 0, 0, 0, 0, sourceY, texWidth, texHeight);

        GlStateManager.disableDepth();
        GlStateManager.depthMask(false);
        // The GUI alpha test must not be allowed to drop any of this.
        GlStateManager.disableAlpha();
        GlStateManager.enableTexture2D();
        GlStateManager.disableBlend();

        // Downsample chain: each step draws the previous copy into a buffer half
        // its size. Every buffer holds nothing but the strip, stretched to fill
        // it, so all of the small buffer's rows and columns go on the strip
        // instead of on the empty screen around it.
        for (int i = 0; i < chainLevels; ++i)
        {
            PlatformOpenGL._wglBindFramebuffer(GL_FRAMEBUFFER, blurFramebuffer);
            PlatformOpenGL._wglFramebufferTexture2D(GL_FRAMEBUFFER, GL_COLOR_ATTACHMENT0,
                    RealOpenGLEnums.GL_TEXTURE_2D, EaglercraftGPU.getNativeTexture(chainTextures[i]), 0);
            PlatformOpenGL._wglViewport(0, 0, chainWidths[i], chainHeights[i]);
            GlStateManager.bindTexture(i == 0 ? captureTexture : chainTextures[i - 1]);
            drawQuad(width, 0, height, 1.0F, 0.0F);
        }

        PlatformOpenGL._wglBindFramebuffer(GL_FRAMEBUFFER, null);
        PlatformOpenGL._wglViewport(0, 0, fbWidth, fbHeight);

        GlStateManager.enableBlend();
        GlStateManager.tryBlendFuncSeparate(RealOpenGLEnums.GL_SRC_ALPHA, RealOpenGLEnums.GL_ONE_MINUS_SRC_ALPHA,
                RealOpenGLEnums.GL_ONE, RealOpenGLEnums.GL_ZERO);
        GlStateManager.bindTexture(chainTextures[chainLevels - 1]);

        // Solid against the screen edge, then a ramp that lets the sharp page
        // show back through, so the bar melts into the menu instead of ending
        // on a hard line.
        int fade = Math.min(24, Math.max(10, (y1 - y0) / 2));

        if (y0 <= 0)
        {
            int solidEnd = Math.max(y0, y1 - fade);
            drawFadedQuad(width, y0, solidEnd, copyBottom, copyTop, 1.0F, 1.0F);
            drawFadedQuad(width, solidEnd, y1, copyBottom, copyTop, 1.0F, 0.0F);
        }
        else
        {
            int fadeEnd = Math.min(y1, y0 + fade);
            drawFadedQuad(width, y0, fadeEnd, copyBottom, copyTop, 0.0F, 1.0F);
            drawFadedQuad(width, fadeEnd, y1, copyBottom, copyTop, 1.0F, 1.0F);
        }

        GlStateManager.enableAlpha();
        GlStateManager.depthMask(true);
        // Depth stays disabled afterwards, as the rest of the GUI expects.
    }

    private static void ensureBuffers(int texWidth, int texHeight, int levels)
    {
        if (captureTexture > 0 && (captureWidth != texWidth || captureHeight != texHeight))
        {
            GlStateManager.deleteTexture(captureTexture);
            captureTexture = -1;
        }

        if (captureTexture <= 0)
        {
            captureTexture = GlStateManager.generateTexture();
            GlStateManager.bindTexture(captureTexture);
            EaglercraftGPU.glTexParameteri(RealOpenGLEnums.GL_TEXTURE_2D, RealOpenGLEnums.GL_TEXTURE_MIN_FILTER,
                    RealOpenGLEnums.GL_LINEAR);
            EaglercraftGPU.glTexParameteri(RealOpenGLEnums.GL_TEXTURE_2D, RealOpenGLEnums.GL_TEXTURE_MAG_FILTER,
                    RealOpenGLEnums.GL_LINEAR);
            EaglercraftGPU.glTexParameteri(RealOpenGLEnums.GL_TEXTURE_2D, RealOpenGLEnums.GL_TEXTURE_WRAP_S,
                    RealOpenGLEnums.GL_CLAMP_TO_EDGE);
            EaglercraftGPU.glTexParameteri(RealOpenGLEnums.GL_TEXTURE_2D, RealOpenGLEnums.GL_TEXTURE_WRAP_T,
                    RealOpenGLEnums.GL_CLAMP_TO_EDGE);
            EaglercraftGPU.glTexImage2D(RealOpenGLEnums.GL_TEXTURE_2D, 0, RealOpenGLEnums.GL_RGBA, texWidth, texHeight,
                    0, RealOpenGLEnums.GL_RGBA, RealOpenGLEnums.GL_UNSIGNED_BYTE, (ByteBuffer) null);
            captureWidth = texWidth;
            captureHeight = texHeight;
        }

        if (chainTextures != null && chainBaseWidth == texWidth && chainBaseHeight == texHeight
                && chainLevels == levels)
        {
            return;
        }

        if (chainTextures != null)
        {
            for (int i = 0; i < chainTextures.length; ++i)
            {
                GlStateManager.deleteTexture(chainTextures[i]);
            }
        }

        chainLevels = levels;
        chainBaseWidth = texWidth;
        chainBaseHeight = texHeight;
        chainTextures = new int[levels];
        chainWidths = new int[levels];
        chainHeights = new int[levels];

        for (int i = 0; i < levels; ++i)
        {
            int w = Math.max(1, texWidth >> (i + 1));
            int h = Math.max(1, texHeight >> (i + 1));
            int tex = GlStateManager.generateTexture();
            GlStateManager.bindTexture(tex);
            EaglercraftGPU.glTexParameteri(RealOpenGLEnums.GL_TEXTURE_2D, RealOpenGLEnums.GL_TEXTURE_MIN_FILTER,
                    RealOpenGLEnums.GL_LINEAR);
            EaglercraftGPU.glTexParameteri(RealOpenGLEnums.GL_TEXTURE_2D, RealOpenGLEnums.GL_TEXTURE_MAG_FILTER,
                    RealOpenGLEnums.GL_LINEAR);
            EaglercraftGPU.glTexParameteri(RealOpenGLEnums.GL_TEXTURE_2D, RealOpenGLEnums.GL_TEXTURE_WRAP_S,
                    RealOpenGLEnums.GL_CLAMP_TO_EDGE);
            EaglercraftGPU.glTexParameteri(RealOpenGLEnums.GL_TEXTURE_2D, RealOpenGLEnums.GL_TEXTURE_WRAP_T,
                    RealOpenGLEnums.GL_CLAMP_TO_EDGE);
            EaglercraftGPU.glTexImage2D(RealOpenGLEnums.GL_TEXTURE_2D, 0, RealOpenGLEnums.GL_RGBA, w, h, 0,
                    RealOpenGLEnums.GL_RGBA, RealOpenGLEnums.GL_UNSIGNED_BYTE, (ByteBuffer) null);
            chainTextures[i] = tex;
            chainWidths[i] = w;
            chainHeights[i] = h;
        }

        if (blurFramebuffer == null)
        {
            blurFramebuffer = PlatformOpenGL._wglCreateFramebuffer();
        }
    }

    /**
     * Draws the blurred strip between two screen rows with its own alpha ramp,
     * so the bar can fade out towards the content below or above it.
     */
    private static void drawFadedQuad(int width, int yTop, int yBottom, int copyBottom, int copyTop, float alphaTop,
            float alphaBottom)
    {
        float stripHeight = (float) (copyBottom - copyTop);
        float vTop = (float) (copyBottom - yTop) / stripHeight;
        float vBottom = (float) (copyBottom - yBottom) / stripHeight;

        GlStateManager.color(1.0F, 1.0F, 1.0F, 1.0F);
        WorldRenderer buffer = Tessellator.getInstance().getBuffer();
        buffer.begin(RealOpenGLEnums.GL_QUADS, DefaultVertexFormats.POSITION_TEX_COLOR);
        buffer.pos(0.0D, (double) yBottom, 0.0D).tex(0.0D, (double) vBottom).color(1.0F, 1.0F, 1.0F, alphaBottom)
                .endVertex();
        buffer.pos((double) width, (double) yBottom, 0.0D).tex(1.0D, (double) vBottom).color(1.0F, 1.0F, 1.0F, alphaBottom)
                .endVertex();
        buffer.pos((double) width, (double) yTop, 0.0D).tex(1.0D, (double) vTop).color(1.0F, 1.0F, 1.0F, alphaTop)
                .endVertex();
        buffer.pos(0.0D, (double) yTop, 0.0D).tex(0.0D, (double) vTop).color(1.0F, 1.0F, 1.0F, alphaTop).endVertex();
        Tessellator.getInstance().draw();
    }

    /** Draws the whole screen width between two screen rows, sampling u 0..1. */
    private static void drawQuad(int width, int yTop, int yBottom, float vTop, float vBottom)
    {
        GlStateManager.color(1.0F, 1.0F, 1.0F, 1.0F);
        WorldRenderer buffer = Tessellator.getInstance().getBuffer();
        buffer.begin(RealOpenGLEnums.GL_QUADS, DefaultVertexFormats.POSITION_TEX);
        buffer.pos(0.0D, (double) yBottom, 0.0D).tex(0.0D, (double) vBottom).endVertex();
        buffer.pos((double) width, (double) yBottom, 0.0D).tex(1.0D, (double) vBottom).endVertex();
        buffer.pos((double) width, (double) yTop, 0.0D).tex(1.0D, (double) vTop).endVertex();
        buffer.pos(0.0D, (double) yTop, 0.0D).tex(0.0D, (double) vTop).endVertex();
        Tessellator.getInstance().draw();
    }
}
