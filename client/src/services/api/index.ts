import { authApi } from "./auth";
import { usersApi } from "./users";
import { shareApi } from "./share";
import { schedulingApi } from "./scheduling";
import { billingApi } from "./billing";
import { grapeRankApi } from "./graperank";
import { adminApi } from "./admin";
import { passkeyVaultApi } from "./passkeyVault";
import { blockedApi } from "./blocked";
import { compromisedApi } from "./compromised";
import { labelsApi } from "./labels";
// Not here: ./aiUsage, read only by Settings › Billing (a lazy page), for the
// same reason as what follows.
// Not here: ./oauth, the `/connect` consent page's calls. Only that page and
// Settings › Connected apps load them, so they import the module itself; through
// this barrel they would ship to every visitor in the entry chunk
// (buildChecks/bundleBudget LAZY_ONLY).

// Only the two session facts callers outside this folder read; the transport
// helpers stay internal to the folder rather than becoming public surface.
export { isAuthRedirecting, resumeSession, setRouteRequiresSession } from "./core";
export { ApiError } from "./error";
export * from "./auth";
export * from "./users";
export * from "./share";
export * from "./scheduling";
export * from "./billing";
export * from "./graperank";
export * from "./admin";
export * from "./passkeyVault";
export * from "./blocked";
export * from "./compromised";
export * from "./labels";

/**
 * Every domain's calls under the one name 90-odd modules already import.
 * Spread rather than nested, so `apiClient.getUserStats(...)` still reads the
 * same; a caller that wants only one domain can import that module directly.
 */
export const apiClient = {
  ...authApi,
  ...usersApi,
  ...shareApi,
  ...schedulingApi,
  ...billingApi,
  ...grapeRankApi,
  ...adminApi,
  ...passkeyVaultApi,
  ...blockedApi,
  ...compromisedApi,
  ...labelsApi,
};
