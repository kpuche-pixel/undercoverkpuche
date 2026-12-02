package fr.villagerskins;

import java.io.IOException;
import java.io.Reader;
import java.io.Writer;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;
import java.util.Properties;

/** Réglages lus dans config/villagerskins.properties (créé au premier lancement). */
public final class SkinConfig {
    /** Préfixe qui désigne explicitement un skin dans le nom : « skin:Notch ». */
    public static String prefix = "skin:";
    /** Si le skin n'est pas dans le dossier, télécharger celui du joueur Minecraft du même pseudo. */
    public static boolean onlineSkins = true;
    /** Un villageois nommé exactement comme un fichier du dossier prend ce skin, sans préfixe. */
    public static boolean matchPlainNames = true;
    /** Masque « skin:xxx » dans le nom affiché au-dessus du villageois. */
    public static boolean hidePrefixInName = true;
    /** Applique aussi les skins aux marchands ambulants. */
    public static boolean wanderingTraders = true;

    private SkinConfig() {
    }

    public static void load(Path file) {
        Properties p = new Properties();
        if (Files.exists(file)) {
            try (Reader r = Files.newBufferedReader(file, StandardCharsets.UTF_8)) {
                p.load(r);
            } catch (IOException e) {
                VillagerSkinsClient.LOGGER.warn("Impossible de lire {}", file, e);
            }
        }
        prefix = p.getProperty("prefix", prefix).trim();
        if (prefix.isEmpty()) {
            prefix = "skin:";
        }
        onlineSkins = bool(p, "online_skins", onlineSkins);
        matchPlainNames = bool(p, "match_plain_names", matchPlainNames);
        hidePrefixInName = bool(p, "hide_prefix_in_name", hidePrefixInName);
        wanderingTraders = bool(p, "wandering_traders", wanderingTraders);
        save(file);
    }

    private static boolean bool(Properties p, String key, boolean def) {
        String v = p.getProperty(key);
        return v == null ? def : Boolean.parseBoolean(v.trim());
    }

    private static void save(Path file) {
        String text = """
                # Villager Skins
                # Renommez un villageois (étiquette + enclume) en « skin:<nom> » pour lui donner un skin.
                # <nom> est soit un fichier PNG du dossier config/villagerskins/, soit un pseudo Minecraft.

                # Préfixe à écrire avant le nom du skin.
                prefix=%s
                # Télécharger le skin d'un joueur Minecraft quand aucun fichier ne correspond.
                online_skins=%s
                # Un villageois nommé exactement comme un fichier (ex. « Bob » pour bob.png) prend ce skin sans préfixe.
                match_plain_names=%s
                # Cacher « skin:<nom> » dans le nom affiché (« Bob skin:Notch » s'affiche « Bob »).
                hide_prefix_in_name=%s
                # Appliquer aussi les skins aux marchands ambulants.
                wandering_traders=%s
                """.formatted(prefix, onlineSkins, matchPlainNames, hidePrefixInName, wanderingTraders);
        try {
            Files.createDirectories(file.getParent());
            try (Writer w = Files.newBufferedWriter(file, StandardCharsets.UTF_8)) {
                w.write(text);
            }
        } catch (IOException e) {
            VillagerSkinsClient.LOGGER.warn("Impossible d'écrire {}", file, e);
        }
    }
}
