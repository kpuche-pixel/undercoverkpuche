package fr.villagerskins;

import java.io.IOException;
import java.net.URI;
import java.net.http.HttpClient;
import java.net.http.HttpRequest;
import java.net.http.HttpResponse;
import java.nio.charset.StandardCharsets;
import java.time.Duration;
import java.util.Base64;
import java.util.regex.Pattern;

import com.google.gson.JsonArray;
import com.google.gson.JsonElement;
import com.google.gson.JsonObject;
import com.google.gson.JsonParser;

/** Télécharge le skin d'un joueur Minecraft à partir de son pseudo (API publique de Mojang). */
public final class MojangSkins {
    /** Le PNG du skin et son modèle d'après Mojang. */
    public record Download(byte[] png, boolean slim) {
    }

    private static final Pattern USERNAME = Pattern.compile("[A-Za-z0-9_]{1,16}");
    private static final HttpClient HTTP = HttpClient.newBuilder()
            .connectTimeout(Duration.ofSeconds(10))
            .followRedirects(HttpClient.Redirect.NORMAL)
            .build();

    private MojangSkins() {
    }

    public static boolean isUsername(String key) {
        return USERNAME.matcher(key).matches();
    }

    public static Download fetch(String username) throws IOException, InterruptedException {
        JsonObject profile = getJson("https://api.mojang.com/users/profiles/minecraft/" + username);
        if (profile == null || !profile.has("id")) {
            throw new IOException("aucun joueur Minecraft ne s'appelle « " + username + " »");
        }
        String id = profile.get("id").getAsString();
        JsonObject session = getJson("https://sessionserver.mojang.com/session/minecraft/profile/" + id);
        if (session == null || !session.has("properties")) {
            throw new IOException("profil de « " + username + " » introuvable");
        }
        JsonArray properties = session.getAsJsonArray("properties");
        for (JsonElement element : properties) {
            JsonObject property = element.getAsJsonObject();
            if (!"textures".equals(property.get("name").getAsString())) {
                continue;
            }
            String decoded = new String(Base64.getDecoder().decode(property.get("value").getAsString()), StandardCharsets.UTF_8);
            JsonObject textures = JsonParser.parseString(decoded).getAsJsonObject().getAsJsonObject("textures");
            if (textures == null || !textures.has("SKIN")) {
                break;
            }
            JsonObject skin = textures.getAsJsonObject("SKIN");
            String url = skin.get("url").getAsString().replace("http://", "https://");
            boolean slim = skin.has("metadata")
                    && skin.getAsJsonObject("metadata").has("model")
                    && "slim".equals(skin.getAsJsonObject("metadata").get("model").getAsString());
            if (!url.startsWith("https://textures.minecraft.net/")) {
                throw new IOException("adresse de skin inattendue : " + url);
            }
            return new Download(get(url), slim);
        }
        throw new IOException("« " + username + " » n'a pas de skin personnalisé");
    }

    private static JsonObject getJson(String url) throws IOException, InterruptedException {
        HttpResponse<byte[]> response = send(url);
        if (response.statusCode() == 204 || response.statusCode() == 404) {
            return null;
        }
        if (response.statusCode() != 200) {
            throw new IOException("Mojang a répondu " + response.statusCode() + " pour " + url);
        }
        return JsonParser.parseString(new String(response.body(), StandardCharsets.UTF_8)).getAsJsonObject();
    }

    private static byte[] get(String url) throws IOException, InterruptedException {
        HttpResponse<byte[]> response = send(url);
        if (response.statusCode() != 200) {
            throw new IOException("téléchargement impossible (" + response.statusCode() + ") : " + url);
        }
        return response.body();
    }

    private static HttpResponse<byte[]> send(String url) throws IOException, InterruptedException {
        HttpRequest request = HttpRequest.newBuilder(URI.create(url))
                .timeout(Duration.ofSeconds(15))
                .header("User-Agent", "VillagerSkins-Minecraft-Mod")
                .GET()
                .build();
        return HTTP.send(request, HttpResponse.BodyHandlers.ofByteArray());
    }
}
