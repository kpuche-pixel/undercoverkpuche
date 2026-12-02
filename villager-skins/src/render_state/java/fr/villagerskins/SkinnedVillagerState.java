package fr.villagerskins;

import net.minecraft.client.renderer.entity.state.HumanoidRenderState;

/** État de rendu d'un villageois affiché avec un modèle de joueur. */
public class SkinnedVillagerState extends HumanoidRenderState {
    /** Texture du skin (ResourceLocation ou Identifier selon la version). */
    public Object texture;
    public boolean slim;
}
