# Pinned versions

Everything is pinned so a build next month resolves to exactly what we tested. Lockfiles enforce it: `brain/package-lock.json`, `android/gradle/libs.versions.toml` + the wrapper checksum, `ios/…/Package.resolved`.

| Component | Version | Where pinned | Notes |
| - | - | - | - |
| Ditto Kotlin SDK | `com.ditto:ditto-kotlin:5.2.0` | `android/gradle/libs.versions.toml` | |
| Ditto Swift SDK | `DittoSwiftPackage` **exactly** 5.2.0 | `ios/project.yml`, `Package.resolved` | binary checksum `a26ba4c0…8b4f` (verified) |
| Ditto JS/Node SDK | `@dittolive/ditto` 5.2.0 | `brain/package.json` (exact) | ships `linux-arm64` for the Pi |
| Android Gradle Plugin | 8.9.3 | `libs.versions.toml` | same combo as Ditto's own Android quickstart |
| Kotlin | 2.3.20 | `libs.versions.toml` | Ditto 5.2.0 depends on kotlin-stdlib 2.3.21 |
| Gradle | 8.11.1 | `gradle-wrapper.properties` | wrapper jar and distribution SHA-256 verified against gradle.org |
| Compose BOM | 2026.04.01 | `libs.versions.toml` | |
| Android SDK | compileSdk 36 / targetSdk 36 / minSdk 26 | `app/build.gradle.kts` | |
| JDK (build) | 17+ (Android Studio's bundled JBR 21 works) | | |
| Swift | 6.0 language mode | `ios/project.yml` | |
| Xcode | **26.2+** to deploy to iOS 26 devices | | 16.4 can typecheck but has no iOS 26 device support |
| iOS deployment target | 17.0 | `ios/project.yml` | |
| XcodeGen | 2.49.0 | dev tool only | `cd ios && xcodegen` |
| Node | 22.18+ (Mac); 26 LTS planned for the Pi | `brain/package.json` engines | runs `.ts` directly (type stripping), no build step |
| TypeScript | 7.0.2 | `brain/package.json` | typecheck only |
