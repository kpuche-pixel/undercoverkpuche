package fr.villagerskins;

import java.io.ByteArrayInputStream;
import java.io.IOException;

import com.mojang.blaze3d.platform.NativeImage;
import net.minecraft.client.Minecraft;
import net.minecraft.client.renderer.texture.DynamicTexture;
import net.minecraft.resources.ResourceLocation;

/** Enregistre un PNG comme texture du jeu. Doit être appelé sur le fil de rendu. */
public final class TextureCompat {
    private TextureCompat() {
    }

    public static Object register(String path, byte[] png) throws IOException {
        NativeImage image = NativeImage.read(new ByteArrayInputStream(png));
        ResourceLocation id = ResourceLocation.fromNamespaceAndPath(VillagerSkinsClient.MOD_ID, path);
        Minecraft.getInstance().getTextureManager().register(id, new DynamicTexture(() -> "villagerskins:" + path, image));
        return id;
    }

    public static void release(Object id) {
        Minecraft.getInstance().getTextureManager().release((ResourceLocation) id);
    }
}
