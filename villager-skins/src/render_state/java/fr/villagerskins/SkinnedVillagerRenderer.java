package fr.villagerskins;

import com.mojang.blaze3d.vertex.PoseStack;
import net.minecraft.client.model.HumanoidModel;
import net.minecraft.client.model.geom.ModelLayers;
import net.minecraft.client.renderer.entity.EntityRendererProvider;
import net.minecraft.world.entity.Mob;

/**
 * Dessine un villageois avec le modèle de joueur standard (bras larges ou fins),
 * pour que n'importe quel skin de joueur s'applique correctement.
 */
public class SkinnedVillagerRenderer extends SkinRendererBase {
    private final boolean slim;

    public SkinnedVillagerRenderer(EntityRendererProvider.Context context, boolean slim) {
        // Le maillage du joueur contient aussi la 2e couche (veste, manches, jambières) : elle suit les membres.
        super(context, new HumanoidModel<>(context.bakeLayer(slim ? ModelLayers.PLAYER_SLIM : ModelLayers.PLAYER)), 0.5F);
        this.slim = slim;
    }

    @Override
    public SkinnedVillagerState createRenderState() {
        return new SkinnedVillagerState();
    }

    @Override
    public void extractRenderState(Mob entity, SkinnedVillagerState state, float partialTick) {
        super.extractRenderState(entity, state, partialTick);
        SkinManager.Skin skin = SkinManager.skinFor(entity);
        state.texture = skin != null ? skin.textureId() : null;
        state.slim = slim;
    }

    @Override
    protected void scale(SkinnedVillagerState state, PoseStack poseStack) {
        // Même échelle que les joueurs ; moitié pour les bébés villageois.
        float scale = state.isBaby ? 0.5F : 0.9375F;
        poseStack.scale(scale, scale, scale);
    }
}
