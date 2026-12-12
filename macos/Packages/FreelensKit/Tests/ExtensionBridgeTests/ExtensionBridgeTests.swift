/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import Testing

@testable import ExtensionBridge

@Test func moduleName() {
  #expect(ExtensionBridgeModule.name == "ExtensionBridge")
}
