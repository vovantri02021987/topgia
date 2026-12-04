import { defineCloudflareConfig } from "@opennextjs/cloudflare";
// Mọi dữ liệu đều động nên không cần incremental cache.
export default defineCloudflareConfig();
