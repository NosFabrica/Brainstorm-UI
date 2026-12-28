import { useEffect, useState } from "react";
import { useLocation } from "wouter";
import { use$ } from "applesauce-react/hooks";
import { KeyRound, Trash2 } from "lucide-react";

import {
  isPasskeyCancelled,
  passkeyMethod,
  PasskeyMismatchError,
  PasskeyPrfUnsupportedError,
} from "@/accounts/passkey";
import { syncPendingPasskeys } from "@/accounts/passkey-flow";
import { isUnlockCancelled } from "@/accounts/local-signer";
import { PasskeyIcon } from "@/components/PasskeyIcon";

import { installUnlockPrompt, unlockPrompt$ } from "@/accounts/unlock-request";
import { localAccountFor } from "@/accounts/login";
import type { UnlockFailure } from "@/accounts/restore";
import { removeAccountFromDevice } from "@/accounts/login-flow";
import { HeldPurchasesWarning } from "@/components/HeldPurchasesWarning";
import { afterPaint } from "@/lib/afterPaint";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";

// Module scope, not an effect: a Locked Account can be asked to sign before any
// effect has run, and the prompt must outlive a StrictMode remount.
installUnlockPrompt();

const FAILURE_COPY: Record<UnlockFailure, string> = {
  "wrong-password": "That's not the recovery password for this account. Try again.",
  "unusable-backup":
    "This backup needs more memory than this browser allows. Try a desktop browser, or sign in with your key.",
};

/** `npub1abcd…wxyz` — enough to tell two of your own Accounts apart. */
function shortNpub(npub: string): string {
  return npub.length > 20 ? `${npub.slice(0, 12)}…${npub.slice(-6)}` : npub;
}

/**
 * The Unlock modal: the one place this app asks for a Recovery password.
 *
 * Mounted once, for whatever the user just did — following someone, editing a
 * profile, activating NIP-85. The copy is deliberately generic: naming the action
 * would mean threading an intent string through every signing call site, and the
 * user knows what they clicked.
 */
export function UnlockModal() {
  const prompt = use$(unlockPrompt$);
  const [, navigate] = useLocation();
  const [password, setPassword] = useState("");
  const [unlocking, setUnlocking] = useState(false);
  const [failure, setFailure] = useState<UnlockFailure | null>(null);
  const [pane, setPane] = useState<"passkey" | "password" | "forgotten" | "removing">("password");
  const [passkeyError, setPasskeyError] = useState<string | null>(null);
  const [passkeySheetClosed, setPasskeySheetClosed] = useState(false);
  const method = passkeyMethod();

  // A fresh request is a fresh question — including one that arrives while the
  // "forgotten it" pane is open. A passkey, where there is one, is asked first:
  // it is one tap where the password is a word to remember.
  useEffect(() => {
    setPassword("");
    setUnlocking(false);
    setFailure(null);
    setPasskeyError(null);
    setPasskeySheetClosed(false);
    setPane(prompt?.passkey ? "passkey" : "password");
  }, [prompt]);

  if (!prompt) return null;

  const submit = async (event: React.FormEvent) => {
    event.preventDefault();
    if (unlocking || !password) return;

    setFailure(null);
    setUnlocking(true);
    // The disabled control and "Unlocking…" must be on screen BEFORE the key
    // derivation starts: it blocks the main thread for up to a second on a phone,
    // and repeat submissions would otherwise queue up behind the freeze.
    await afterPaint();

    // A throw here shouldn't be possible — an attempt reports its failure rather
    // than raising — but swallowing one silently would leave a dead dialog with a
    // disabled button and no way out.
    const result = await prompt.submit(password).catch(() => ({ ok: false, reason: "wrong-password" }) as const);
    if (result.ok) return; // the action resumes and this dialog is already closing

    setUnlocking(false);
    setFailure(result.reason);
    setPassword("");
  };

  const unlockWithPasskey = async () => {
    if (unlocking || !prompt.passkey) return;
    setPasskeyError(null);
    setUnlocking(true);
    try {
      await prompt.passkey();
      // The key is open, and with it the Session: a copy the server never got
      // can go up now.
      void syncPendingPasskeys(localAccountFor(prompt.pubkey));
    } catch (error) {
      setUnlocking(false);
      // Signed out or removed while the sheet was up: the action this was for
      // belongs to nobody now, so it is abandoned the way a cancel is.
      if (isUnlockCancelled(error)) {
        prompt.cancel();
        return;
      }
      // Closing the system sheet is changing your mind about the passkey; the
      // dialog stays, with the password still there if there is one. It is also
      // what a passkey deleted from the password manager looks like, which the
      // browser won't tell apart — so after one, say what else works.
      if (isPasskeyCancelled(error)) {
        setPasskeySheetClosed(true);
        return;
      }
      setPasskeyError(
        error instanceof PasskeyMismatchError
          ? "That passkey doesn't open this account. Pick the one you made for it."
          : error instanceof PasskeyPrfUnsupportedError
            ? "That passkey can't unlock your key here."
            : "Couldn't unlock with your passkey. Try again.",
      );
    }
  };

  // Cancelling is a deliberate choice, so the action it interrupted is abandoned
  // quietly — no toast, no error state anywhere.
  const cancel = () => {
    if (!unlocking) prompt.cancel();
  };

  const signInWithKey = () => {
    prompt.cancel();
    navigate("/login?key=1");
  };

  // The Account this box names, which is the Active one by construction — nothing
  // the user didn't start can raise a prompt. Named rather than assumed because
  // what follows destroys a key.
  const removeFromDevice = () => {
    const account = localAccountFor(prompt.pubkey);
    prompt.cancel();
    if (account) removeAccountFromDevice(account);
    navigate("/login");
  };

  return (
    <Dialog open onOpenChange={(next) => !next && cancel()}>
      <DialogContent className="sm:max-w-[440px]" data-testid="modal-unlock">
        {pane === "passkey" && (
          <>
            <DialogHeader>
              <DialogTitle>Unlock your account</DialogTitle>
              <DialogDescription>
                Confirm it's you to continue. It stays unlocked in this tab for the rest of your visit.
              </DialogDescription>
            </DialogHeader>

            <p className="font-mono text-xs text-muted-foreground" data-testid="text-unlock-npub">
              {shortNpub(prompt.npub)}
            </p>

            <Button
              type="button"
              variant="neutral"
              size="lg"
              className="w-full"
              onClick={() => void unlockWithPasskey()}
              disabled={unlocking}
              autoFocus
              data-testid="button-unlock-passkey"
            >
              <PasskeyIcon />
              {unlocking ? `Waiting for ${method.label}…` : `Unlock with ${method.withPhrase}`}
            </Button>

            {passkeyError && (
              <p
                role="alert"
                className="text-sm text-red-600 dark:text-red-400"
                data-testid="text-unlock-passkey-error"
              >
                {passkeyError}
              </p>
            )}
            {!passkeyError && passkeySheetClosed && (
              <p className="text-xs text-muted-foreground" data-testid="text-unlock-passkey-missing">
                No passkey for this account in the list? It may have been deleted from your password manager.{" "}
                {prompt.hasPassword ? "Use your recovery password instead." : "Sign in with your key instead."}
              </p>
            )}

            <DialogFooter className="flex-row items-center justify-between gap-2 sm:justify-between">
              {prompt.hasPassword ? (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto px-0"
                  onClick={() => setPane("password")}
                  disabled={unlocking}
                  data-testid="button-unlock-use-password"
                >
                  Use recovery password
                </Button>
              ) : (
                <Button
                  type="button"
                  variant="link"
                  size="sm"
                  className="h-auto px-0"
                  onClick={signInWithKey}
                  disabled={unlocking}
                  data-testid="button-unlock-passkey-use-key"
                >
                  Sign in with your key
                </Button>
              )}
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={cancel}
                disabled={unlocking}
                data-testid="button-unlock-passkey-cancel"
              >
                Cancel
              </Button>
            </DialogFooter>
          </>
        )}

        {pane === "password" && (
          <>
            <DialogHeader>
              <DialogTitle>Unlock your account</DialogTitle>
              <DialogDescription>
                Enter your recovery password to continue. Your account stays unlocked in this tab for the rest of your
                visit.
              </DialogDescription>
            </DialogHeader>

            <form onSubmit={(e) => void submit(e)} className="space-y-3">
              <div className="space-y-1.5">
                <Label htmlFor="unlock-password">Recovery password</Label>
                <Input
                  id="unlock-password"
                  name="password"
                  type="password"
                  autoComplete="current-password"
                  autoFocus
                  value={password}
                  onChange={(e) => setPassword(e.target.value)}
                  disabled={unlocking}
                  data-testid="input-unlock-password"
                />
                <p className="font-mono text-xs text-muted-foreground" data-testid="text-unlock-npub">
                  {shortNpub(prompt.npub)}
                </p>
              </div>

              {failure && (
                <p role="alert" className="text-sm text-red-600 dark:text-red-400" data-testid="text-unlock-error">
                  {FAILURE_COPY[failure]}
                </p>
              )}

              <DialogFooter className="gap-2 pt-1">
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  onClick={cancel}
                  disabled={unlocking}
                  data-testid="button-unlock-cancel"
                >
                  Cancel
                </Button>
                <Button type="submit" size="sm" disabled={unlocking || !password} data-testid="button-unlock-submit">
                  {/* No spinner: the thread is blocked, so an animation would visibly stall. */}
                  {unlocking ? "Unlocking…" : "Unlock"}
                </Button>
              </DialogFooter>
            </form>

            <div className="flex items-center gap-4">
              <button
                type="button"
                className="self-start text-xs text-brand-link hover:underline disabled:opacity-50"
                onClick={() => setPane("forgotten")}
                disabled={unlocking}
                data-testid="button-unlock-forgotten"
              >
                Forgotten it?
              </button>
              {prompt.passkey && (
                <button
                  type="button"
                  className="self-start text-xs text-brand-link hover:underline disabled:opacity-50"
                  onClick={() => setPane("passkey")}
                  disabled={unlocking}
                  data-testid="button-unlock-back-to-passkey"
                >
                  Use {method.withPhrase} instead
                </button>
              )}
            </div>
          </>
        )}

        {pane === "forgotten" && (
          <>
            <DialogHeader>
              <DialogTitle>There's no way to reset it</DialogTitle>
              <DialogDescription>
                {prompt.passkey
                  ? "Your recovery password opens your backup, and nobody can reset it, not even us. Your passkey still unlocks this device, and you can also do one of these."
                  : "Your recovery password is the only thing that opens the copy of your key on this device. Nobody can reset it, not even us, but you can still do one of these."}
              </DialogDescription>
            </DialogHeader>

            <div className="space-y-2">
              <Button
                variant="outline"
                className="w-full justify-start"
                onClick={signInWithKey}
                data-testid="button-unlock-use-key"
              >
                <KeyRound /> Sign in with your key
              </Button>
              <p className="px-1 text-xs text-muted-foreground">
                If you still have your key, or a backup file and its password, use it to sign in again.
              </p>

              <Button
                variant="ghost"
                className="w-full justify-start text-red-600 hover:text-red-700"
                onClick={() => setPane("removing")}
                data-testid="button-unlock-remove"
              >
                <Trash2 /> Remove from this device
              </Button>
              <p className="px-1 text-xs text-muted-foreground">Forget {shortNpub(prompt.npub)} here.</p>
            </div>

            <DialogFooter>
              <Button variant="ghost" size="sm" onClick={() => setPane("password")} data-testid="button-unlock-back">
                Back
              </Button>
            </DialogFooter>
          </>
        )}

        {pane === "removing" && (
          <>
            <DialogHeader>
              <DialogTitle>Remove this account?</DialogTitle>
              <DialogDescription>
                This deletes this browser's copy of the key. If it's your only copy, the account is gone for good and
                nobody can bring it back.
              </DialogDescription>
              <HeldPurchasesWarning account={localAccountFor(prompt.pubkey)} />
            </DialogHeader>

            <DialogFooter className="gap-2">
              <Button variant="ghost" size="sm" onClick={() => setPane("forgotten")} data-testid="button-unlock-keep">
                Keep it
              </Button>
              <Button
                variant="destructive"
                size="sm"
                onClick={removeFromDevice}
                data-testid="button-unlock-remove-confirm"
              >
                Remove
              </Button>
            </DialogFooter>
          </>
        )}
      </DialogContent>
    </Dialog>
  );
}
