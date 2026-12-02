package fr.villagerskins;

import java.io.IOException;
import java.nio.charset.StandardCharsets;
import java.nio.file.Files;
import java.nio.file.Path;

import net.fabricmc.api.ClientModInitializer;
import net.fabricmc.loader.api.FabricLoader;
import org.slf4j.Logger;
import org.slf4j.LoggerFactory;

public final class VillagerSkinsClient implements ClientModInitializer {
    public static final String MOD_ID = "villagerskins";
    public static final Logger LOGGER = LoggerFactory.getLogger("Villager Skins");

    @Override
    public void onInitializeClient() {
        Path config = FabricLoader.getInstance().getConfigDir();
        SkinConfig.load(config.resolve("villagerskins.properties"));
        Path folder = config.resolve("villagerskins");
        SkinLibrary.init(folder);
        writeReadme(folder);
    }

    private static void writeReadme(Path folder) {
        Path readme = folder.resolve("LISEZ-MOI.txt");
        if (Files.exists(readme)) {
            return;
        }
        String text = """
                Déposez ici des skins Minecraft au format PNG (64x64, ou l'ancien format 64x32).

                  notch.png       -> renommez un villageois « skin:notch » (ou simplement « notch »)
                  alex_slim.png   -> « _slim » à la fin force le modèle aux bras fins (Alex)

                Le modèle bras fins / bras larges est sinon détecté automatiquement.
                Si aucun fichier ne correspond, le skin du joueur Minecraft portant ce pseudo est téléchargé.
                Appuyez sur F3+T en jeu pour recharger les skins après avoir modifié un fichier.
                """;
        try {
            Files.writeString(readme, text, StandardCharsets.UTF_8);
        } catch (IOException e) {
            LOGGER.warn("Impossible d'écrire {}", readme, e);
        }
    }
}
