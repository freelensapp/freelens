# Freelens for macOS (native)

Layout:

- `Freelens.xcodeproj`: thin app target. `FreelensApp/` and `FreelensAppTests/` are synchronized folders, so new files need no project edit.
- `Packages/FreelensKit`: targets `SidecarClient`, `KubeKit`, `DesignSystem`, `AppFeatures` and `ExtensionBridge`, each with a test target. `AppFeatures` also depends on SwiftTerm, kept below 1.19 because newer releases add a build plugin that `xcodebuild` refuses to run without `-skipPackagePluginValidation`.
- `scripts/bundle-sidecar.sh`: build phase that will bundle the sidecar.

The shared scheme runs `Freelens.xctestplan`, which includes the app tests and the five FreelensKit test targets. `swift test --package-path macos/Packages/FreelensKit` also works and is a useful check for package-only changes.

Build and test:

```sh
xcodebuild -project macos/Freelens.xcodeproj -scheme Freelens build test
swift test --package-path macos/Packages/FreelensKit
```
