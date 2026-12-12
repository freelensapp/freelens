/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import AppFeatures
import DesignSystem
import ExtensionBridge
import KubeKit
import SidecarClient
import Testing

@Test func packageModulesLink() {
  #expect(AppFeaturesModule.name == "AppFeatures")
  #expect(DesignSystemModule.name == "DesignSystem")
  #expect(ExtensionBridgeModule.name == "ExtensionBridge")
  #expect(KubeKitModule.name == "KubeKit")
  #expect(SidecarClientModule.name == "SidecarClient")
}
