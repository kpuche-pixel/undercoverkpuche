package fr.villagerskins.mixin;

import fr.villagerskins.SkinnedVillagerRenderers;
import net.minecraft.client.renderer.entity.EntityRenderDispatcher;
import net.minecraft.client.renderer.entity.EntityRenderer;
import net.minecraft.world.entity.Entity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

@Mixin(EntityRenderDispatcher.class)
public abstract class EntityRenderDispatcherMixin {
    @Inject(method = "getRenderer", at = @At("HEAD"), cancellable = true)
    private void villagerskins$rendererForEntity(Entity entity, CallbackInfoReturnable<EntityRenderer<?>> cir) {
        EntityRenderer<?> renderer = SkinnedVillagerRenderers.forEntity(entity);
        if (renderer != null) {
            cir.setReturnValue(renderer);
        }
    }
}
