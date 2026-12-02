package fr.villagerskins;

import java.awt.image.BufferedImage;
import java.io.ByteArrayInputStream;
import java.io.ByteArrayOutputStream;
import java.io.IOException;

import javax.imageio.ImageIO;

/**
 * Prépare un skin trouvé sur Internet pour le modèle de joueur standard :
 * vérifie la taille, convertit l'ancien format 64x32 en 64x64 (comme le jeu le fait pour les joueurs),
 * et détecte le modèle bras fins (Alex) ou bras larges (Steve).
 */
public final class SkinImages {
    /** Le PNG prêt à charger, et le modèle à utiliser. */
    public record Prepared(byte[] png, boolean slim) {
    }

    private SkinImages() {
    }

    /** @param slimHint modèle imposé, ou null pour le détecter */
    public static Prepared prepare(byte[] data, Boolean slimHint) throws IOException {
        System.setProperty("java.awt.headless", "true");
        BufferedImage source = ImageIO.read(new ByteArrayInputStream(data));
        if (source == null) {
            throw new IOException("ce fichier n'est pas une image PNG lisible");
        }
        int width = source.getWidth();
        int height = source.getHeight();
        boolean legacy = height * 2 == width;
        if (width < 64 || width % 64 != 0 || (height != width && !legacy)) {
            throw new IOException("taille " + width + "x" + height + " : un skin doit faire 64x64 ou 64x32 (ou un multiple)");
        }
        int s = width / 64;
        Skin img = new Skin(width);
        for (int y = 0; y < height; y++) {
            for (int x = 0; x < width; x++) {
                img.px[y * width + x] = source.getRGB(x, y);
            }
        }

        if (legacy) {
            // Les anciens skins n'ont qu'un bras et une jambe : le jeu les recopie en miroir.
            img.fill(0, 32, 64, 32, s, 0);
            img.copy(4, 16, 16, 32, 4, 4, s);
            img.copy(8, 16, 16, 32, 4, 4, s);
            img.copy(0, 20, 24, 32, 4, 12, s);
            img.copy(4, 20, 16, 32, 4, 12, s);
            img.copy(8, 20, 8, 32, 4, 12, s);
            img.copy(12, 20, 16, 32, 4, 12, s);
            img.copy(44, 16, -8, 32, 4, 4, s);
            img.copy(48, 16, -8, 32, 4, 4, s);
            img.copy(40, 20, 0, 32, 4, 12, s);
            img.copy(44, 20, -8, 32, 4, 12, s);
            img.copy(48, 20, -16, 32, 4, 12, s);
            img.copy(52, 20, -8, 32, 4, 12, s);
        }

        boolean slim = slimHint != null ? slimHint : !legacy && img.transparent(54, 20, 56, 32, s);

        img.opaque(0, 0, 32, 16, s);
        if (legacy) {
            img.notchTransparencyHack(32, 0, 64, 32, s);
        }
        img.opaque(0, 16, 64, 32, s);
        img.opaque(16, 48, 48, 64, s);

        BufferedImage out = new BufferedImage(width, width, BufferedImage.TYPE_INT_ARGB);
        out.setRGB(0, 0, width, width, img.px, 0, width);
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        ImageIO.write(out, "png", bytes);
        return new Prepared(bytes.toByteArray(), slim);
    }

    /** Image carrée en ARGB ; les coordonnées sont celles d'un skin 64x64, multipliées par s. */
    private static final class Skin {
        final int size;
        final int[] px;

        Skin(int size) {
            this.size = size;
            this.px = new int[size * size];
        }

        void fill(int x, int y, int w, int h, int s, int color) {
            for (int dy = 0; dy < h * s; dy++) {
                for (int dx = 0; dx < w * s; dx++) {
                    px[(y * s + dy) * size + x * s + dx] = color;
                }
            }
        }

        /** Copie le rectangle (x, y, w, h) décalé de (ox, oy), retourné horizontalement. */
        void copy(int x, int y, int ox, int oy, int w, int h, int s) {
            int pw = w * s;
            int ph = h * s;
            for (int dy = 0; dy < ph; dy++) {
                for (int dx = 0; dx < pw; dx++) {
                    int from = (y * s + dy) * size + x * s + dx;
                    int to = ((y + oy) * s + dy) * size + (x + ox) * s + (pw - 1 - dx);
                    px[to] = px[from];
                }
            }
        }

        boolean transparent(int x0, int y0, int x1, int y1, int s) {
            for (int y = y0 * s; y < y1 * s; y++) {
                for (int x = x0 * s; x < x1 * s; x++) {
                    if ((px[y * size + x] >>> 24) != 0) {
                        return false;
                    }
                }
            }
            return true;
        }

        void opaque(int x0, int y0, int x1, int y1, int s) {
            for (int y = y0 * s; y < y1 * s; y++) {
                for (int x = x0 * s; x < x1 * s; x++) {
                    px[y * size + x] |= 0xFF000000;
                }
            }
        }

        /** Les anciens skins sans transparence avaient un chapeau plein : on le rend invisible. */
        void notchTransparencyHack(int x0, int y0, int x1, int y1, int s) {
            for (int y = y0 * s; y < y1 * s; y++) {
                for (int x = x0 * s; x < x1 * s; x++) {
                    if ((px[y * size + x] >>> 24) < 128) {
                        return;
                    }
                }
            }
            for (int y = y0 * s; y < y1 * s; y++) {
                for (int x = x0 * s; x < x1 * s; x++) {
                    px[y * size + x] &= 0x00FFFFFF;
                }
            }
        }
    }
}
