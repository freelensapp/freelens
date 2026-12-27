/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { act, waitFor } from "@testing-library/react";
import { noop } from "es-toolkit";
import { autorun } from "mobx";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import registeredResourceMapKindsInjectable from "../../renderer/components/resource-map/registered-kinds.injectable";
import { getApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";

import type { ResourceMapRegistration, ResourceMapSection } from "../../renderer/components/resource-map/registration";
import type { ApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";
import type { FakeExtensionOptions } from "../../renderer/components/test-utils/get-extension-fake";

const apiVersion = "gateway.networking.k8s.io/v1";

const extensionWith = (name: string, resourceMaps: ResourceMapRegistration[]): FakeExtensionOptions => ({
  id: `${name}-id`,
  name,
  rendererOptions: { resourceMaps },
});

const gateways = extensionWith("gateways", [{ maps: ["network"], kinds: [{ kind: "Gateway", apiVersion }] }]);
const routes = extensionWith("routes", [
  { maps: ["network", "workloads"], kinds: [{ kind: "HTTPRoute", apiVersion }] },
  { maps: ["netwrk" as ResourceMapSection], kinds: [{ kind: "Lost", apiVersion }] },
  { maps: ["network"], kinds: [{ kind: "NoVersion" } as never] },
]);

describe("kinds that extensions add to the resource maps", () => {
  const logError = vi.fn();
  let builder: ApplicationBuilder;
  let stopObserving: () => void;

  const kindsOf = (section: ResourceMapSection) =>
    builder.applicationWindow.only.di
      .inject(registeredResourceMapKindsInjectable, section)
      .get()
      .map(({ kind }) => kind)
      .sort();

  beforeEach(async () => {
    logError.mockClear();
    builder = getApplicationBuilder();
    builder.setEnvironmentToClusterFrame();
    builder.beforeWindowStart(({ windowDi }) => {
      windowDi.override(loggerInjectionToken, () => ({
        error: logError,
        warn: noop,
        debug: noop,
        info: noop,
        silly: noop,
      }));
    });
    await builder.render();

    // Whether an extension is enabled for the cluster resolves only while something observes it, as a map does.
    stopObserving = autorun(() => kindsOf("network"));

    await act(async () => {
      builder.extensions.enable(gateways, routes);
    });
    await waitFor(() => expect(kindsOf("network")).toHaveLength(2), { timeout: 300 });
  });

  afterEach(() => {
    stopObserving();
  });

  it("are on the maps that the registrations name", () => {
    expect(kindsOf("network")).toEqual(["Gateway", "HTTPRoute"]);
    expect(kindsOf("workloads")).toEqual(["HTTPRoute"]);
    expect(kindsOf("storage")).toEqual([]);
  });

  it("are left out with an error when the registration is wrong", () => {
    expect(logError.mock.calls.map(([message]) => message)).toEqual([
      expect.stringContaining('routes: resourceMaps[1] is rejected: there is no map "netwrk"'),
      expect.stringContaining('routes: resourceMaps[2] is rejected: an entry of "kinds" has no'),
    ]);
  });

  it("leave the maps when their extension is disabled", async () => {
    await act(async () => {
      builder.extensions.disable(gateways);
    });

    expect(kindsOf("network")).toEqual(["HTTPRoute"]);
  });
});
