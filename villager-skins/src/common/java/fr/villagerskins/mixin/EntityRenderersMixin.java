package fr.villagerskins.mixin;

import java.util.Map;

import fr.villagerskins.SkinManager;
import fr.villagerskins.SkinnedVillagerRenderers;
import net.minecraft.client.renderer.entity.EntityRendererProvider;
import net.minecraft.client.renderer.entity.EntityRenderers;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/** Les rendus d'entités sont recréés à chaque rechargement des ressources (démarrage, F3+T) : on crée les nôtres en même temps. */
@Mixin(EntityRenderers.class)
public abstract class EntityRenderersMixin {
    @Inject(method = "createEntityRenderers", at = @At("RETURN"))
    private static void villagerskins$createRenderers(EntityRendererProvider.Context context, CallbackInfoReturnable<Map<?, ?>> cir) {
        SkinnedVillagerRenderers.create(context);
        SkinManager.reloadAll();
    }
}
