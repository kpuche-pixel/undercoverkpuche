package fr.villagerskins;

import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.model.PlayerModel;
import net.minecraft.client.model.geom.ModelLayers;
import net.minecraft.client.renderer.entity.EntityRendererProvider;
import net.minecraft.client.renderer.entity.MobRenderer;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.entity.Mob;

/**
 * Dessine un villageois avec le modèle de joueur standard (bras larges ou fins),
 * pour que n'importe quel skin de joueur s'applique correctement.
 */
public class SkinnedVillagerRenderer extends MobRenderer<Mob, PlayerModel<Mob>> {
    private static final ResourceLocation FALLBACK = ResourceLocation.withDefaultNamespace("textures/entity/villager/villager.png");

    public SkinnedVillagerRenderer(EntityRendererProvider.Context context, boolean slim) {
        super(context, new PlayerModel<>(context.bakeLayer(slim ? ModelLayers.PLAYER_SLIM : ModelLayers.PLAYER), slim), 0.5F);
    }

    @Override
    public ResourceLocation getTextureLocation(Mob entity) {
        SkinManager.Skin skin = SkinManager.skinFor(entity);
        return skin != null ? (ResourceLocation) skin.textureId() : FALLBACK;
    }

    @Override
    protected void scale(Mob entity, PoseStack poseStack, float partialTick) {
        // Même échelle que les joueurs ; le modèle gère lui-même les proportions des bébés.
        poseStack.scale(0.9375F, 0.9375F, 0.9375F);
    }
}
