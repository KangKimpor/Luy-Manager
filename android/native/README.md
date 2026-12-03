# Native Android app, version 0.2.1

This build uses rebuilt Supabase project `lesfzlirqkwvmevhrgug`. Version code 4
updates the temporary recovery build (version code 3) while preserving app storage.
See [rebuild status](../../docs/SUPABASE_REBUILD.md) before updating the phone.

This is the first native core build for testing on the Samsung S25 Ultra. It uses Android views, private SQLite storage, Android Keystore encryption for session tokens, HTTPS to the existing Supabase project, and Android JobScheduler for retries. There is no WebView or JavaScript runtime in the APK.

## Included

- Google sign-in using PKCE and the native callback `com.luymanager.nativeapp://auth/callback`.
- Cached home balances, monthly cash flow, account balances, and searchable activity with 50-entry pages.
- Offline expense, income, refund, and two-leg transfer entries, plus account creation.
- Exact integer cents for USD and hundredths of riel for KHR. Amounts such as `9993.55 KHR` stay exact.
- Per-user draft and ledger isolation, a durable ordered upload queue, and lost-response recovery using stable row IDs and exact field comparison.
- Background retry on an available network. Android may delay jobs while the app is restricted or the phone is idle. Opening the app or tapping Sync now also attempts sync.
- Local reads and balance calculations run separately from network requests. Overlapping sync requests share one network sequence.
- Budgets can be viewed. Balance totals remain separate by currency.

## Scope and remaining checks

Version 0.3.0 opens the real web app inside the APK (a WebView signed in with the phone's own session) for everything the native screens do not cover: editing, deleting and restoring transactions, reports, budgets, accounts, settings, exchange rate, Telegram, and import and export. Those screens need a connection. The native screens keep offline entry, the upload queue and cached reading. Native Activity and Home totals convert between USD and KHR the way the web does (the amount stored with the entry, otherwise the latest synced rate). Splits and mixed-currency tenders are available through the web screens only. Dates use Cambodia time.

Automated checks use isolated local fixtures and simulated server responses. They do not establish successful production Google sign-in, production upload/RLS behavior under a real user session, or frame-rate/battery behavior on a Samsung phone. The redirect allowlist save was submitted with the owner's approval, but its persisted dashboard state must still be confirmed after the browser connection is restored.

Keep the existing web app available while testing. Pending entries exist on the phone until confirmed by the server, so uninstalling or clearing app storage before sync removes them. Signing out is blocked while entries are pending. Local ledger files remain in private app storage after sign-out, and app backups are disabled.

## Build

Use JDK 17 and Android SDK platform 36. In this folder create ignored `local.properties` with your SDK path:

```properties
sdk.dir=C:/path/to/android_sdk
```

Create ignored `backend.properties` with the project's public publishable key:

```properties
publishableKey=sb_publishable_REPLACE_WITH_PUBLIC_KEY
```

Only a public publishable key belongs in an APK. Never use a secret or service-role key. Release builds reject a missing or invalid publishable key.

Gradle 8.11.1 runs on JDK 17 through 23. Newer Android Studio builds ship a JBR 25, which Gradle rejects with "Unsupported class file major version 69". Point `JAVA_HOME` at a JDK 21 before building if the terminal picks that runtime:

```powershell
$env:JAVA_HOME = '<path to a JDK 21>'
./gradlew.bat --no-daemon testDebugUnitTest assembleRelease lint
```

The unsigned output is `app/build/outputs/apk/release/app-release-unsigned.apk`. Use Android SDK `zipalign` and `apksigner` to align and sign it with the retained `../android.keystore`, alias `android`. Keep the same key for updates and increment `versionCode` for each release. Signing passwords are not stored in this repository.

The current workstation keeps the signing password in a Windows DPAPI-protected credential file at `%USERPROFILE%/.bubblewrap/luy-manager/signing-password.xml`. It can only be opened under the Windows account that created it. Preserve the keystore and recoverable signing credentials separately before moving to a different computer.

## Verification

Run the unit tests, release assembly, and Android lint command above. Tests cover native navigation, durable offline entries, fractional riel, transfer atomicity, paging past 100 entries, draft selection, slow networks, sync coalescing, per-user isolation, interrupted uploads, malformed downloads, and ledger reconciliation.

On the phone, verify these before relying on the native app for daily use:

1. Install the signed APK and confirm Google sign-in returns to the app, then wait for Up to date.
2. Compare USD and KHR account balances with the web app.
3. Enable airplane mode, add an entry, close and reopen the app, and confirm the pending entry remains.
4. Reconnect, tap Sync now, and confirm exactly one entry appears in both apps and the pending count reaches zero.
5. Check transfer legs, keyboard layout, text scaling, scrolling, back navigation, and startup on the S25 Ultra.
6. Confirm behavior after token expiry, process termination, phone restart, and Samsung battery restrictions.

Only use an entry you intend to keep when testing with your production account.
## Build record, 2026-10-24

- 22 automated tests passed, with zero failures or errors.
- Release assembly passed. Android lint reported zero errors and 10 warnings, primarily synchronous durable preferences and English UI strings in code.
- APK signature and ZIP alignment verified. Package `com.luymanager.nativeapp`, minimum Android API 28, target API 36, version code 1.
- Final APK SHA-256: `8CEB65AB345EDE160FB7EF3659705B120FC96B9A4D03AF0161299FD68A55AE70`.
- No physical Android device was attached. No authenticated production financial writes were performed for testing. At the initial build, source changes and the APK were local to this checkout. The user subsequently requested publishing the source to main; the APK and signing files remain ignored and local.

## Version 0.6.0, 2026-11-21

Matches the web app at this commit, tuned for the Samsung Galaxy S25 Ultra (about 412dp wide, Android 15 and 16).

- Activity and Home list a transfer once, as the leg that left the account, like the web's `collapseTransfers`. Filtering to the destination account keeps the incoming leg.
- The amount keypad and Save button are raised 3D keycaps drawn from the same tokens as `.key-btn` and `.add-save-btn`, with the cap travelling down on press and a keyboard-tap haptic.
- The riel keypad has the decimal point back (`. 0 000` and delete, four across). Bank KHR keeps two decimals, so the old layout could not enter `9993.55`. The `000` key no longer appends after a decimal point, matching the web rule.
- Insets include the display cutout, so in landscape the punch-hole camera no longer covers content. The web screens and sign-in pad for the keyboard explicitly, since `adjustResize` stops resizing an edge-to-edge window from API 35.
- The web screens register a predictive back callback. Android 16 stops calling `onBackPressed` for apps targeting API 36, so the back gesture used to close the screen instead of going back a page.

Checks: 49 native unit tests passed, release assembly passed, Android lint reported 0 errors. No physical device or emulator was attached, so layout on the S25 Ultra itself is not yet verified.

## Version 0.7.0, 2026-12-03

Brings the native Android app 1:1 with the web app at commit `a0dc622`, tuned for the Samsung Galaxy S25 Ultra (412dp wide, Android 15 and 16, API 36 target).

- Add transaction matches the redesigned web screen: flat keypad and flat Save pill with spring press feedback and confirmation haptic, bare currency symbol when empty, live unpadded entry (`$5` instead of `$5.00`, `$5.` while typing decimals), `USD | KHR` switch and Clipboard paste in the top tools row, ranked account rail with starred main accounts (`is_main`) and pinned Search sheet, 5-tile category grid (top 4 plus More), Today/Yesterday/Date chooser, and Transfer More options with Swap and optional Amount received override.
- Bottom navigation matches the web's 5-tab capsule (`Home`, `Activity`, `Accounts`, `Budgets`, `Insights`) plus the circular Add FAB, and hides on Add transaction so every entry control fits cleanly on one S25 Ultra screen.
- Pinned `entry_shortcuts` sync alongside the ledger and merge ahead of learned habits in Add again.
- Activity drops the duplicate Add button and repeated currency badges on rows, and counts collapsed transfers in the Entries total.
- Removed explanatory UI function descriptions across Sign in, Home, Entry, and Settings.
- `LedgerStore` upgrades to version 3 to trigger one full snapshot backfill for `entry_shortcuts` and `accounts.is_main` without losing local records or pending outbox writes.
- `versionCode 11`, `versionName 0.7.0`.

Checks: 61 native unit tests passed, release assembly passed, Android lint reported 0 errors. No physical device or emulator was attached, so layout on the S25 Ultra itself should still be verified after install.

## Version 0.7.1, 2026-12-03

Fixes 0.7.0 opening to an almost blank screen on the S25 Ultra, with only the logo and the Settings button in the middle.

- The app bar's flexible spacer was a bare `View` with `WRAP_CONTENT` height. A bare View fills an `AT_MOST` height, so the top row took the whole window and pushed the title, status, content and bottom navigation to zero height. All six weight spacers now have zero height.
- New test `appBarLeavesRoomForContentOnEveryRootScreen` lays out every top-level screen at S25 Ultra size and fails on the 0.7.0 code.
- `versionCode 12`, `versionName 0.7.1`.

Robolectric needs a 64-bit JDK. On this workstation `~/.bubblewrap/jdk/jdk-17.0.11+9` is 32-bit and every activity test fails with "native runtime is not supported on Windows 11 (x86)"; use `~/.bubblewrap/jdk/windows-x64/jdk-17.0.20.1+1` as `JAVA_HOME`.

Checks: 62 native unit tests passed, release assembly passed, Android lint reported 0 errors. The signed release APK was installed on an Android emulator and opened to the sign-in screen with no crash. Signed-in screens were verified by the layout test, not on the phone.
