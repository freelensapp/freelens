/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import Testing

@testable import AppFeatures

@Test func moduleName() {
  #expect(AppFeaturesModule.name == "AppFeatures")
}
