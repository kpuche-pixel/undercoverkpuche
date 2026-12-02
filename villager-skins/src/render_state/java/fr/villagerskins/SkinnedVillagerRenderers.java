package fr.villagerskins;

import net.minecraft.client.renderer.entity.EntityRenderer;
import net.minecraft.client.renderer.entity.EntityRendererProvider;
import net.minecraft.client.renderer.entity.state.EntityRenderState;
import net.minecraft.world.entity.Entity;

/** Choisit notre rendu à la place de celui du villageois quand son nom demande un skin. */
public final class SkinnedVillagerRenderers {
    private static SkinnedVillagerRenderer wide;
    private static SkinnedVillagerRenderer slim;

    private SkinnedVillagerRenderers() {
    }

    public static void create(EntityRendererProvider.Context context) {
        try {
            wide = new SkinnedVillagerRenderer(context, false);
            slim = new SkinnedVillagerRenderer(context, true);
        } catch (RuntimeException e) {
            wide = null;
            slim = null;
            VillagerSkinsClient.LOGGER.error("Impossible de créer le rendu des villageois à skin", e);
        }
    }

    public static EntityRenderer<?, ?> forEntity(Entity entity) {
        if (wide == null || !SkinNames.isTarget(entity)) {
            return null;
        }
        SkinManager.Skin skin = SkinManager.skinFor(entity);
        if (skin == null) {
            return null;
        }
        return skin.slim() ? slim : wide;
    }

    public static EntityRenderer<?, ?> forState(EntityRenderState state) {
        if (state instanceof SkinnedVillagerState skinned && wide != null) {
            return skinned.slim ? slim : wide;
        }
        return null;
    }
}
