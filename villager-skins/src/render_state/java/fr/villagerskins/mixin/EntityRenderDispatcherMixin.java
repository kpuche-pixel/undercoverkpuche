package fr.villagerskins.mixin;

import fr.villagerskins.SkinnedVillagerRenderers;
import net.minecraft.client.renderer.entity.EntityRenderDispatcher;
import net.minecraft.client.renderer.entity.EntityRenderer;
import net.minecraft.client.renderer.entity.state.EntityRenderState;
import net.minecraft.world.entity.Entity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(EntityRenderDispatcher.class)
public abstract class EntityRenderDispatcherMixin {
    @Inject(method = "getRenderer(Lnet/minecraft/world/entity/Entity;)Lnet/minecraft/client/renderer/entity/EntityRenderer;",
            at = @At("HEAD"), cancellable = true)
    private void villagerskins$rendererForEntity(Entity entity, CallbackInfoReturnable<EntityRenderer<?, ?>> cir) {
        EntityRenderer<?, ?> renderer = SkinnedVillagerRenderers.forEntity(entity);
        if (renderer != null) {
            cir.setReturnValue(renderer);
        }
    }

    // N'existe qu'à partir de 1.21.5 : avant, le rendu est toujours choisi à partir de l'entité.
    @Inject(method = "getRenderer(Lnet/minecraft/client/renderer/entity/state/EntityRenderState;)Lnet/minecraft/client/renderer/entity/EntityRenderer;",
            at = @At("HEAD"), cancellable = true, require = 0)
    private void villagerskins$rendererForState(EntityRenderState state, CallbackInfoReturnable<EntityRenderer<?, ?>> cir) {
        EntityRenderer<?, ?> renderer = SkinnedVillagerRenderers.forState(state);
        if (renderer != null) {
            cir.setReturnValue(renderer);
        }
    }
}
