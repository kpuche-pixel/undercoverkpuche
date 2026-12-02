package fr.villagerskins.mixin;

import fr.villagerskins.SkinConfig;
import fr.villagerskins.SkinNames;
import net.minecraft.client.Minecraft;
import net.minecraft.network.chat.Component;
import net.minecraft.world.entity.Entity;
import org.spongepowered.asm.mixin.Mixin;
import org.spongepowered.asm.mixin.injection.At;
import org.spongepowered.asm.mixin.injection.Inject;
import org.spongepowered.asm.mixin.injection.callback.CallbackInfoReturnable;

/**
 * Côté client seulement : « Bob skin:Notch » s'affiche « Bob », et « skin:Notch » s'affiche « Notch ».
 * Le vrai nom n'est pas modifié (le serveur et la sauvegarde le gardent tel quel).
 */
@Mixin(Entity.class)
public abstract class EntityMixin {
    @Inject(method = "getCustomName", at = @At("RETURN"), cancellable = true)
    private void villagerskins$hideSkinPrefix(CallbackInfoReturnable<Component> cir) {
        Component name = cir.getReturnValue();
        if (name == null || SkinNames.readingRawName || !SkinConfig.hidePrefixInName) {
            return;
        }
        Entity self = (Entity) (Object) this;
        // Le serveur intégré (solo) tourne dans un autre fil : on ne touche qu'aux entités du client.
        Minecraft client = Minecraft.getInstance();
        if (!SkinNames.isTarget(self) || client == null || !client.isSameThread()) {
            return;
        }
        SkinNames.Selection selection = SkinNames.parse(name.getString());
        if (selection != null && !selection.displayName().equals(name.getString())) {
            cir.setReturnValue(Component.literal(selection.displayName()).withStyle(name.getStyle()));
        }
    }
}
