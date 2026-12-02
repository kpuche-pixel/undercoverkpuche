package fr.villagerskins;

import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.Entity;

/**
 * Lit le skin demandé dans le nom d'un villageois.
 * <ul>
 *   <li>« skin:Notch » : skin « notch », nom affiché « Notch » ;</li>
 *   <li>« Bob skin:Notch » : skin « notch », nom affiché « Bob » ;</li>
 *   <li>« Bob » : skin « bob » seulement si bob.png existe dans le dossier.</li>
 * </ul>
 */
public final class SkinNames {
    /** Ce que le nom demande : la clé du skin et le nom à afficher à la place. */
    public record Selection(String key, String displayName) {
    }

    private static final Pattern KEY = Pattern.compile("[A-Za-z0-9_.\\-]{1,64}");
    private static final Selection NONE = new Selection("", "");
    private static final Map<String, Selection> CACHE = new LinkedHashMap<>(64, 0.75f, true) {
        @Override
        protected boolean removeEldestEntry(Map.Entry<String, Selection> eldest) {
            return size() > 512;
        }
    };

    private static int cachedGeneration = -1;
    private static String cachedPrefix;
    private static Pattern explicit;

    /** Vrai pendant que le mod lit le vrai nom (voir EntityMixin). */
    public static boolean readingRawName;

    private SkinNames() {
    }

    public static boolean isTarget(Entity entity) {
        // Les constantes EntityType.VILLAGER… ont changé de classe en 26.2 : la clé de traduction, elle, ne change pas.
        String id = entity.getType().getDescriptionId();
        return "entity.minecraft.villager".equals(id)
                || (SkinConfig.wanderingTraders && "entity.minecraft.wandering_trader".equals(id));
    }

    /** Le nom tel que l'étiquette l'a donné, sans le masquage du préfixe. */
    public static String rawName(Entity entity) {
        boolean previous = readingRawName;
        readingRawName = true;
        try {
            Component name = entity.getCustomName();
            return name == null ? null : name.getString();
        } finally {
            readingRawName = previous;
        }
    }

    /** Le skin demandé par cette entité, ou null. */
    public static Selection selectionFor(Entity entity) {
        if (!isTarget(entity)) {
            return null;
        }
        String raw = rawName(entity);
        return raw == null ? null : parse(raw);
    }

    public static synchronized Selection parse(String name) {
        SkinLibrary.find("");
        if (cachedGeneration != SkinLibrary.generation()) {
            cachedGeneration = SkinLibrary.generation();
            CACHE.clear();
        }
        Selection cached = CACHE.get(name);
        if (cached == null) {
            cached = compute(name);
            CACHE.put(name, cached);
        }
        return cached == NONE ? null : cached;
    }

    /** Vide le cache (les fichiers du dossier ont pu changer). */
    public static synchronized void clearCache() {
        CACHE.clear();
    }

    private static Selection compute(String name) {
        if (!SkinConfig.prefix.equals(cachedPrefix)) {
            cachedPrefix = SkinConfig.prefix;
            explicit = Pattern.compile("(?i)(?:^|\\s)" + Pattern.quote(cachedPrefix) + "\\s*(" + KEY.pattern() + ")");
        }
        Matcher m = explicit.matcher(name);
        if (m.find()) {
            String key = normalize(m.group(1));
            if (key.isEmpty()) {
                return NONE;
            }
            String display = (name.substring(0, m.start()) + " " + name.substring(m.end())).trim().replaceAll("\\s{2,}", " ");
            if (display.isEmpty()) {
                display = m.group(1);
                if (display.toLowerCase(Locale.ROOT).endsWith(".png")) {
                    display = display.substring(0, display.length() - 4);
                }
            }
            return new Selection(key, display);
        }
        if (SkinConfig.matchPlainNames) {
            String key = normalize(name.trim());
            if (!key.isEmpty() && KEY.matcher(key).matches() && SkinLibrary.find(key) != null) {
                return new Selection(key, name);
            }
        }
        return NONE;
    }

    private static String normalize(String key) {
        String k = key.toLowerCase(Locale.ROOT);
        if (k.endsWith(".png")) {
            k = k.substring(0, k.length() - 4);
        }
        return k;
    }
}
