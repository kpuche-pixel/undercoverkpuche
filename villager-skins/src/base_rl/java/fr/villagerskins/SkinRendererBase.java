package fr.villagerskins;

import net.minecraft.client.model.HumanoidModel;
import net.minecraft.client.renderer.entity.EntityRendererProvider;
import net.minecraft.client.renderer.entity.MobRenderer;
import net.minecraft.resources.ResourceLocation;
import net.minecraft.world.entity.Mob;

/** Seule partie du rendu qui dépend du nom de la classe d'identifiant (ResourceLocation). */
public abstract class SkinRendererBase extends MobRenderer<Mob, SkinnedVillagerState, HumanoidModel<SkinnedVillagerState>> {
    private static final ResourceLocation FALLBACK = ResourceLocation.withDefaultNamespace("textures/entity/villager/villager.png");

    protected SkinRendererBase(EntityRendererProvider.Context context, HumanoidModel<SkinnedVillagerState> model, float shadow) {
        super(context, model, shadow);
    }

    @Override
    public ResourceLocation getTextureLocation(SkinnedVillagerState state) {
        return state.texture != null ? (ResourceLocation) state.texture : FALLBACK;
    }
}
