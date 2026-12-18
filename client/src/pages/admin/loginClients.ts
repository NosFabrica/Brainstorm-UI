/** A user row's signup or last client; null covers "before tracking", "no login yet" and "none told". */
export const NO_CLIENT_RECORDED = "—";

/** A login that told no client: no `client` tag and no Origin. */
export const UNIDENTIFIED_CLIENT = "Unidentified app";

export function recordedClient(client: string | null | undefined): string {
  return client || NO_CLIENT_RECORDED;
}

export function loginClientName(client: string | null | undefined): string {
  return client || UNIDENTIFIED_CLIENT;
}
