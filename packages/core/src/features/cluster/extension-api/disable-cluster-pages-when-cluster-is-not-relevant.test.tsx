/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { act } from "@testing-library/react";
import { beforeEach, describe, expect, it } from "vitest";
import { getApplicationBuilder } from "../../../renderer/components/test-utils/get-application-builder";

import type { RenderResult } from "@testing-library/react";

import type { ApplicationBuilder } from "../../../renderer/components/test-utils/get-application-builder";
import type { TestExtensionRenderer } from "../../../renderer/components/test-utils/get-extension-fake";

describe("disable-cluster-pages-when-cluster-is-not-relevant", () => {
  let builder: ApplicationBuilder;
  let rendered: RenderResult;
  let rendererTestExtension: TestExtensionRenderer;
  let resolveIsEnabledForCluster: (isEnabled: boolean) => void;

  beforeEach(async () => {
    builder = getApplicationBuilder();

    builder.setEnvironmentToClusterFrame();

    // The answer is given up front rather than to a call: whether the application has asked by
    // then depends on what it rendered, which the tests do not control.
    const isEnabledForCluster = new Promise<boolean>((resolve) => {
      resolveIsEnabledForCluster = resolve;
    });

    const testExtension = {
      id: "test-extension-id",
      name: "test-extension",

      rendererOptions: {
        isEnabledForCluster: () => isEnabledForCluster,

        clusterPages: [
          {
            components: {
              Page: () => <div data-testid="some-test-page">Some page</div>,
            },
          },
        ],
      },
    };

    rendered = await builder.render();

    builder.extensions.enable(testExtension);

    rendererTestExtension = builder.extensions.get("test-extension-id").applicationWindows.only;
  });

  describe("given not yet known if extension should be enabled for the cluster, when navigating", () => {
    beforeEach(async () => {
      await act(() => rendererTestExtension.navigate());
    });

    it("renders", () => {
      expect(rendered.baseElement).toMatchSnapshot();
    });

    it("does not show the page", () => {
      const actual = rendered.queryByTestId("some-test-page");

      expect(actual).not.toBeInTheDocument();
    });
  });

  describe("given extension shouldn't be enabled for the cluster, when navigating", () => {
    beforeEach(async () => {
      await act(async () => resolveIsEnabledForCluster(false));

      await act(() => rendererTestExtension.navigate());
    });

    it("renders", () => {
      expect(rendered.baseElement).toMatchSnapshot();
    });

    it("does not show the page", () => {
      const actual = rendered.queryByTestId("some-test-page");

      expect(actual).not.toBeInTheDocument();
    });
  });

  describe("given extension should be enabled for the cluster, when navigating", () => {
    beforeEach(async () => {
      await act(async () => resolveIsEnabledForCluster(true));

      await act(() => rendererTestExtension.navigate());
    });

    it("renders", () => {
      expect(rendered.baseElement).toMatchSnapshot();
    });

    it("shows the page", () => {
      const actual = rendered.getByTestId("some-test-page");

      expect(actual).toBeInTheDocument();
    });
  });
});
