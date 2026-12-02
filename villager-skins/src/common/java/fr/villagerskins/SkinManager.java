package fr.villagerskins;

import java.nio.file.Files;
import java.util.ArrayList;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicInteger;

import net.minecraft.client.Minecraft;
import net.minecraft.world.entity.Entity;

/**
 * Charge les skins en arrière-plan et garde les textures prêtes.
 * Tant qu'un skin charge (ou s'il est introuvable), le villageois garde son apparence normale.
 */
public final class SkinManager {
    /** Un skin prêt : l'identifiant de sa texture (ResourceLocation ou Identifier selon la version) et son modèle. */
    public record Skin(Object textureId, boolean slim) {
    }

    private static final long RETRY_LOCAL_MS = 5_000;
    private static final long RETRY_ONLINE_MS = 10 * 60_000;

    private static final class Entry {
        volatile Skin skin;
        volatile boolean loading = true;
        volatile long failedAt;
        volatile boolean online;
        volatile String lastError;
    }

    private static final Map<String, Entry> ENTRIES = new ConcurrentHashMap<>();
    private static final AtomicInteger COUNTER = new AtomicInteger();
    private static final ExecutorService LOADER = Executors.newFixedThreadPool(2, runnable -> {
        Thread t = new Thread(runnable, "Villager Skins loader");
        t.setDaemon(true);
        return t;
    });

    private SkinManager() {
    }

    /** Le skin à afficher sur cette entité, ou null pour garder le villageois normal. */
    public static Skin skinFor(Entity entity) {
        SkinNames.Selection selection = SkinNames.selectionFor(entity);
        return selection == null ? null : get(selection.key());
    }

    public static Skin get(String key) {
        Entry entry = ENTRIES.get(key);
        if (entry == null) {
            entry = new Entry();
            Entry previous = ENTRIES.putIfAbsent(key, entry);
            if (previous == null) {
                start(key, entry);
            } else {
                entry = previous;
            }
        }
        Skin skin = entry.skin;
        if (skin == null && !entry.loading) {
            long wait = entry.online ? RETRY_ONLINE_MS : RETRY_LOCAL_MS;
            if (System.currentTimeMillis() - entry.failedAt > wait) {
                entry.loading = true;
                start(key, entry);
            }
        }
        return skin;
    }

    /** Oublie toutes les textures (F3+T) : elles seront rechargées depuis les fichiers. */
    public static void reloadAll() {
        List<Entry> old = new ArrayList<>(ENTRIES.values());
        ENTRIES.clear();
        SkinLibrary.rescan();
        SkinNames.clearCache();
        Minecraft.getInstance().execute(() -> {
            for (Entry entry : old) {
                Skin skin = entry.skin;
                if (skin != null) {
                    TextureCompat.release(skin.textureId());
                }
            }
        });
    }

    private static void start(String key, Entry entry) {
        LOADER.execute(() -> {
            try {
                SkinImages.Prepared prepared = load(key, entry);
                String path = "skins/" + sanitize(key) + "_" + COUNTER.incrementAndGet();
                Minecraft.getInstance().execute(() -> {
                    try {
                        if (ENTRIES.get(key) != entry) {
                            return;
                        }
                        entry.skin = new Skin(TextureCompat.register(path, prepared.png()), prepared.slim());
                        VillagerSkinsClient.LOGGER.info("Skin « {} » chargé ({})", key, prepared.slim() ? "bras fins" : "bras larges");
                    } catch (Exception e) {
                        fail(key, entry, e);
                    } finally {
                        entry.loading = false;
                    }
                });
            } catch (Exception e) {
                fail(key, entry, e);
                entry.loading = false;
            }
        });
    }

    private static SkinImages.Prepared load(String key, Entry entry) throws Exception {
        SkinLibrary.LocalSkin local = SkinLibrary.find(key);
        if (local != null) {
            entry.online = false;
            return SkinImages.prepare(Files.readAllBytes(local.file()), local.slim());
        }
        if (SkinConfig.onlineSkins && MojangSkins.isUsername(key)) {
            entry.online = true;
            MojangSkins.Download download = MojangSkins.fetch(key);
            return SkinImages.prepare(download.png(), download.slim());
        }
        entry.online = false;
        throw new java.io.FileNotFoundException("aucun fichier " + key + ".png dans config/villagerskins/");
    }

    private static void fail(String key, Entry entry, Exception e) {
        entry.failedAt = System.currentTimeMillis();
        String message = String.valueOf(e.getMessage());
        if (!message.equals(entry.lastError)) {
            entry.lastError = message;
            VillagerSkinsClient.LOGGER.warn("Skin « {} » indisponible : {}", key, message);
        }
    }

    private static String sanitize(String key) {
        String clean = key.toLowerCase(Locale.ROOT).replaceAll("[^a-z0-9_.-]", "_");
        return clean.isEmpty() ? "skin" : clean;
    }
}
