package fr.villagerskins;

import net.minecraft.client.model.HumanoidModel;
import net.minecraft.client.renderer.entity.EntityRendererProvider;
import net.minecraft.client.renderer.entity.MobRenderer;
import net.minecraft.resources.Identifier;
import net.minecraft.world.entity.Mob;

/** Seule partie du rendu qui dépend du nom de la classe d'identifiant (Identifier). */
public abstract class SkinRendererBase extends MobRenderer<Mob, SkinnedVillagerState, HumanoidModel<SkinnedVillagerState>> {
    private static final Identifier FALLBACK = Identifier.withDefaultNamespace("textures/entity/villager/villager.png");

    protected SkinRendererBase(EntityRendererProvider.Context context, HumanoidModel<SkinnedVillagerState> model, float shadow) {
        super(context, model, shadow);
    }

    @Override
    public Identifier getTextureLocation(SkinnedVillagerState state) {
        return state.texture != null ? (Identifier) state.texture : FALLBACK;
    }
}
