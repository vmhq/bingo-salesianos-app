import { defineCloudflareConfig } from "@opennextjs/cloudflare";
import staticAssetsIncrementalCache from "@opennextjs/cloudflare/overrides/incremental-cache/static-assets-incremental-cache";

// Las páginas estáticas se sirven desde los assets (sin ISR: no hay revalidación en esta app)
export default defineCloudflareConfig({ incrementalCache: staticAssetsIncrementalCache });
