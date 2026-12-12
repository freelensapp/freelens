/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import Testing

@testable import SidecarClient

@Test func moduleName() {
  #expect(SidecarClientModule.name == "SidecarClient")
}
