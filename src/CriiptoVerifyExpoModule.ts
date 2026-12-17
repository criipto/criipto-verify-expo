import { requireNativeModule } from "expo";
import jwtDecode from "jwt-decode";

import {
  Action,
  Claims,
  IduraVerifyInternalError,
  LoginAlreadyInProgressError,
  ModuleNotConfiguredError,
  NoSuitableBrowserError,
  OAuth2Error,
  Prompt,
  RedirectVerificationFailedError,
  UnknownPromptError,
  UserCancelledError,
} from "./types";
import type { NativeLoginResult } from "./NativeLoginResult";

export interface LoginParams {
  acrValues: string;
  scope?: string;
  loginHint?: string;
  prompt?: Prompt;
  action?: Action;
  preferEphemeralSession?: boolean;
  /**
   * The Idura domain to log in against, defaulting to the plugin's default domain. It must be one
   * of the domains in the plugin options, because the OS only returns the redirect to the app for
   * domains declared at build time.
   */
  domain?: string;
}

export interface WarmUpParams {
  /** The Idura domain to warm up, defaulting to the plugin's default domain. */
  domain?: string;
}

export interface LoginResult {
  id_token: string;
  trace_id: string;
  claims: Claims;
}

/**
 * Optionally builds the native SDK ahead of the first `login()`, which moves OIDC discovery, the
 * JWKS fetch and (on Android) the browser scan off the login path. Entirely optional — `login()`
 * builds the SDK itself when it has to.
 *
 * Best effort: it never throws and reports nothing. A real misconfiguration surfaces from
 * `login()` as usual; the native side logs the reason (`CriiptoVerifyExpo` in logcat, `NSLog` on
 * iOS) so it is visible while developing an integration. Idempotent, and cheap once warm, so
 * calling it from an effect on the screen that logs in is fine.
 */
export async function warmUp(params: WarmUpParams = {}): Promise<void> {
  const module = requireNativeModule("CriiptoVerifyExpo");
  await module.warmUp(params);
}

/**
 * Delegates to the native Idura Verify SDK on both iOS and Android. The native
 * code handles OIDC discovery, PKCE, the browser flow (ASWebAuthenticationSession
 * on iOS, Auth Tab / Custom Tab on Android), app switching for MitID/BankID, and
 * token exchange. The JS side only has to forward parameters, decode the JWT,
 * and rethrow typed errors. `preferEphemeralSession` is meaningful only on iOS —
 * the Android SDK has no equivalent (Custom Tab sessions don't share cookies
 * with the browser).
 */
export async function login(params: LoginParams): Promise<LoginResult> {
  const module = requireNativeModule("CriiptoVerifyExpo");
  const result: NativeLoginResult = await module.login(params);
  switch (result.kind) {
    case "Success":
      return {
        id_token: result.idToken,
        trace_id: result.traceId,
        claims: jwtDecode<Claims>(result.idToken),
      };
    case "UserCancelled":
      throw new UserCancelledError(result.traceId ?? undefined);
    case "NoSuitableBrowser":
      throw new NoSuitableBrowserError(result.traceId ?? undefined);
    case "LoginAlreadyInProgress":
      throw new LoginAlreadyInProgressError(result.traceId ?? undefined);
    case "OAuthError":
      throw new OAuth2Error(
        result.error,
        result.errorDescription ?? undefined,
        undefined,
        result.traceId ?? undefined,
      );
    case "InternalError":
      throw new IduraVerifyInternalError(result.message, result.traceId ?? undefined);
    case "RedirectVerificationFailed":
      throw new RedirectVerificationFailedError(
        result.message,
        result.redirectUri,
        result.packageName,
        result.signingCertificateFingerprints,
        result.traceId ?? undefined,
      );
    case "ModuleNotConfigured":
      throw new ModuleNotConfiguredError(result.message);
    case "UnknownPrompt":
      throw new UnknownPromptError(result.value);
  }
}
