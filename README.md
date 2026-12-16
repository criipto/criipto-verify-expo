# criipto-verify-expo

The Idura Verify Expo SDK allows your users to authenticate with the European eIDs supported by Idura Verify. It allows your application to act as a [_public client_](https://docs.idura.app/verify/getting-started/glossary/#public-clients), meaning it does not use a client secret, but instead employs [PKCE](https://docs.idura.app/verify/getting-started/glossary/#pkce-proof-key-for-code-exchange) to ensure that a malicious actor cannot intercept the authorization code.

In addition to the basic OIDC flow, the SDK also supports [app switching](https://docs.idura.app/verify/guides/appswitch/).

## Requirements

- Expo SDK **54 or newer** (ships React Native 0.81 / Kotlin 2.1.20 / AGP 8.11).
- Android `minSdkVersion` **26 or newer**. Expo's prebuild default is 24, so you must opt in explicitly via [`expo-build-properties`](https://docs.expo.dev/versions/latest/sdk/build-properties/) — see [Installation](#installation).
- iOS **17.4 or newer**, with `use_frameworks! :linkage => :dynamic`. The Idura Verify iOS SDK is distributed as a Swift Package, which requires dynamic framework linkage. The Expo plugin verifies both via `expo-build-properties`.
- This module includes native code, so it will not work with Expo Go. You must use a build, for instance `npx expo run:ios` / `npx expo run:android` or EAS Build.

Both platforms delegate to the native Idura Verify SDKs ([Android](https://github.com/criipto/idura-verify-android), [iOS](https://github.com/criipto/idura-verify-ios)). Consumers on older Expo releases should stay on `@criipto/verify-expo` 3.x.

## Installation

```sh
npm install @criipto/verify-expo expo-build-properties
```

## Initialization

The SDK assumes that:

- You will be using your [Idura domain](https://docs.idura.app/verify/getting-started/glossary/#domain-idura-domain) to host your redirect URL (both custom domains, \*.criipto.id, and \*.idura.broker domains can be used).
- Your redirect URL will be `https://[YOUR IDURA DOMAIN]/[ios|android]/callback`. Currently, custom redirect URLs are not supported. Open an issue if you need it.

### Configure your application in the Idura dashboard

When a login finishes, the browser opens your redirect URL. The operating system hands that URL to your app, instead of as a web page, only if the domain publishes a file that lists your app ([Android App Links](https://developer.android.com/training/app-links/about) and [iOS Associated domain](https://developer.apple.com/documentation/xcode/supporting-associated-domains)). Idura publishes this file on your Idura domain, based on what you enter in the dashboard. In the [Idura dashboard](https://dashboard.idura.app/applications), open your application and:

1. Add `https://[YOUR IDURA DOMAIN]/android/callback` and `https://[YOUR IDURA DOMAIN]/ios/callback` as redirect URLs.
2. In the **Native/Mobile** section, add your Android application ID, Apple Team ID and iOS Application bundle ID.
3. In the same section, add the fingerprint of your Android app signing key. During development, you can get the fingerprint by running `./gradlew signingReport`. To get the signing key to use for release, see the [Android documentation](https://developer.android.com/training/app-links/configure-assetlinks#declare-website).

### Add your domain and client ID to the expo configuration

The SDK needs to be configured with two pieces of information:

- Your Idura domain, as a bare host name, such as `this-is-an-example.idura.broker`.
- Your Idura client ID.

Then configure both plugins in `app.json`. `expo-build-properties` must appear **before** `@criipto/verify-expo` so its overrides are applied first:

```json
"plugins": [
  ["expo-build-properties", {
    "android": { "minSdkVersion": 26 },
    "ios": { "useFrameworks": "dynamic", "deploymentTarget": "17.4" }
  }],
  ["@criipto/verify-expo", {
    "domain": "YOUR_IDURA_DOMAIN",
    "clientID": "urn:my:application:identifier:XXXX"
  }]
]
```

The plugin fails `expo prebuild` with copy-paste-friendly errors if any of these requirements are unmet.

## Logging in

Call `login()` directly — there's no provider or hook to wire up. Configuration (`domain`, `clientID`) lives in `app.json` and is read by the native modules. Hold the result in your own state (`useState`, zustand, react-query — your call) since the package doesn't keep one for you:

```jsx
// src/LoginButton.jsx
import { useState } from "react";
import { Button, Text } from "react-native";
import { login, OAuth2Error, UserCancelledError } from "@criipto/verify-expo";

export default function LoginButton() {
  const [claims, setClaims] = useState(null);
  const [error, setError] = useState(null);

  const handlePress = async (acrValues) => {
    try {
      const { id_token, trace_id, claims } = await login({ acrValues });
      setClaims(claims);
      setError(null);
    } catch (e) {
      if (e instanceof UserCancelledError) return; // expected; not an error condition
      setError(e);
      setClaims(null);
    }
  };

  return (
    <>
      <Button
        onPress={() => handlePress("urn:grn:authn:dk:mitid:substantial")}
        title="Login with Danish MitID"
      />
      <Button
        onPress={() => handlePress("urn:grn:authn:se:bankid:same-device")}
        title="Login with Swedish BankID"
      />
      <Button onPress={() => handlePress("urn:grn:authn:se:frejaid")} title="Login with Freja ID" />
      <Button
        onPress={() => handlePress("urn:grn:authn:no:bankid:substantial")}
        title="Login with Norwegian BankID"
      />

      {error ? <Text>An error occurred: {error.toString()}</Text> : null}
      {claims ? <Text>{JSON.stringify(claims, null, 2)}</Text> : null}
    </>
  );
}
```

On failure `login()` throws a typed error: `UserCancelledError` for the user dismissing the flow, `OAuth2Error` for IdP errors, `NoSuitableBrowserError` (Android-only) when no Custom Tab-capable browser is installed, `LoginAlreadyInProgressError` (Android-only) when `login()` is called while an earlier call has not returned yet, plus `ModuleNotConfiguredError` / `UnknownPromptError` / `IduraVerifyInternalError`. `RedirectVerificationFailedError` (Android-only, a subclass of `IduraVerifyInternalError`) means the browser could not verify through `https://<redirect host>/.well-known/assetlinks.json` that the app owns the redirect URI: that file has to list `package_name` with one of `signing_certificate_fingerprints`, the SHA-256 fingerprints of the installed build's signing keys. All carry the SDK's `trace_id` where available, for correlation in the Idura dashboard.

## Warming up

The native SDK is built on the first `login()` call, which is when OIDC discovery, the JWKS fetch and — on Android — the scan for a usable browser happen. To take that off the login path, call `warmUp()` from an effect on the screen that logs in:

```ts
import { useEffect } from "react";
import { warmUp } from "@criipto/verify-expo";

useEffect(() => {
  warmUp();
}, []);
```

It is entirely optional, never throws, and is cheap to call more than once. Because it reports nothing, a misconfigured app still fails at `login()` with `ModuleNotConfiguredError` — the native side logs the reason under the `CriiptoVerifyExpo` tag (logcat) or via `NSLog`, so you can see it while wiring up an integration.

## Switching domains at runtime

Some apps need to log in against more than one Idura domain from the same build, for example a hidden review mode that lets App Store reviewers log in against your test domain with test users. The operating system only hands the redirect back to your app for domains declared at build time, so pass the plugin an array of domains, each with the client ID of its application. Exactly one of them must be marked `"default": true`:

```json
[
  "@criipto/verify-expo",
  [
    {
      "domain": "my-app.idura.broker",
      "clientID": "urn:my:application:identifier:XXXX",
      "default": true
    },
    {
      "domain": "my-app-test.idura.broker",
      "clientID": "urn:my:test:application:identifier:YYYY"
    }
  ]
]
```

Then pass `domain` to `login()`, and to `warmUp()` if you use it. Without it, both use the default domain:

```ts
await warmUp({ domain: "my-app-test.idura.broker" });
await login({
  acrValues: "urn:grn:authn:dk:mitid:substantial",
  domain: "my-app-test.idura.broker",
});
```

A domain that is not configured makes `login()` throw `ModuleNotConfiguredError`.

Configure the Native/Mobile section of the application on **every** listed domain, as described in [Configure your application in the Idura dashboard](#configure-your-application-in-the-idura-dashboard). On Android 11 and lower, the system only treats the app as the handler for its links if [all hosts in the manifest verify](https://developer.android.com/training/app-links/verify-android-applinks), so one misconfigured domain breaks login on the others as well.

## Ephemeral sessions (iOS only)

The web view used to display the login page lets you choose between an ephemeral or a shared browser session.

- **An ephemeral session** shares no cookies with the user's default browser, so the user may have to enter their login details. This is the default.
- **A shared session** shares cookies with the user's default browser, so login details may be remembered between logins. However, the system presents a permission dialog ("'Your App' wants to use 'idura.broker' to sign in") each time the user logs in.

The default value is to use an ephemeral session.

It is up to you to decide which flow is better, based on the UX requirements of your application. Not all eIDs require the user to enter anything in the webview — for example, Swedish BankID takes the user directly to their authenticator app. For this reason, you may also want to use a shared session for some eIDs but not others. Pass `preferEphemeralSession` on the `login()` call to override per-flow:

```ts
await login({
  acrValues: "urn:grn:authn:dk:mitid:substantial",
  preferEphemeralSession: false, // opt into a shared browser session
});
```

Danish MitID supports a [re-authentication flow](https://docs.idura.app/verify/e-ids/danish-mitid/#reauthentication), so you do not need to rely on a shared browser session if you need to re-authenticate the user with MitID.

On Android the parameter is silently ignored: Custom Tab sessions don't share cookies with the browser, and the Android SDK doesn't expose the choice.

## Idura

Learn more about Idura and sign up for your free developer account at [idura.eu](https://www.idura.eu).
