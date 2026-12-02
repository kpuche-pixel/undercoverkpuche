package fr.villagerskins;

import java.io.IOException;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.HashMap;
import java.util.Locale;
import java.util.Map;
import java.util.stream.Stream;

/** Les fichiers PNG du dossier config/villagerskins/, indexés par nom en minuscules. */
public final class SkinLibrary {
    /** Un fichier de skin, et le modèle qu'il impose (null : à détecter). */
    public record LocalSkin(Path file, Boolean slim) {
    }

    private static final long RESCAN_MS = 3000;
    private static Path folder;
    private static Map<String, LocalSkin> files = Map.of();
    private static long lastScan;
    /** Change à chaque fois que la liste des fichiers change. */
    private static volatile int generation;

    private SkinLibrary() {
    }

    static void init(Path dir) {
        folder = dir;
        try {
            Files.createDirectories(dir);
        } catch (IOException e) {
            VillagerSkinsClient.LOGGER.warn("Impossible de créer {}", dir, e);
        }
        rescan();
    }

    /** Le fichier qui correspond à cette clé (« notch » trouve notch.png ou notch_slim.png). */
    public static synchronized LocalSkin find(String key) {
        if (System.currentTimeMillis() - lastScan > RESCAN_MS) {
            rescan();
        }
        return files.get(key);
    }

    public static synchronized void rescan() {
        lastScan = System.currentTimeMillis();
        if (folder == null || !Files.isDirectory(folder)) {
            files = Map.of();
            return;
        }
        Map<String, LocalSkin> found = new HashMap<>();
        try (Stream<Path> list = Files.list(folder)) {
            list.filter(Files::isRegularFile).forEach(file -> {
                String name = file.getFileName().toString().toLowerCase(Locale.ROOT);
                if (!name.endsWith(".png")) {
                    return;
                }
                String base = name.substring(0, name.length() - 4);
                Boolean slim = null;
                for (String suffix : new String[]{"_slim", ".slim", "-slim"}) {
                    if (base.endsWith(suffix) && base.length() > suffix.length()) {
                        base = base.substring(0, base.length() - suffix.length());
                        slim = Boolean.TRUE;
                        break;
                    }
                }
                for (String suffix : new String[]{"_wide", ".wide", "-wide", "_classic"}) {
                    if (slim == null && base.endsWith(suffix) && base.length() > suffix.length()) {
                        base = base.substring(0, base.length() - suffix.length());
                        slim = Boolean.FALSE;
                        break;
                    }
                }
                found.putIfAbsent(base, new LocalSkin(file, slim));
            });
        } catch (IOException e) {
            VillagerSkinsClient.LOGGER.warn("Impossible de lister {}", folder, e);
        }
        if (!found.equals(files)) {
            files = found;
            generation++;
        }
    }

    public static int generation() {
        return generation;
    }
}
