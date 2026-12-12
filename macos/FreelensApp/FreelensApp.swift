/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import AppFeatures
import DesignSystem
import SwiftUI

@main
struct FreelensApp: App {
  var body: some Scene {
    WindowGroup {
      ContentView()
    }
  }
}

struct ContentView: View {
  var body: some View {
    NavigationSplitView {
      List {
        Label("Catalog", systemImage: "square.grid.2x2")
      }
      .navigationTitle("Freelens")
    } detail: {
      Text("Freelens")
        .font(.largeTitle)
    }
    .frame(minWidth: 800, minHeight: 500)
  }
}
