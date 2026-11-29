/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { discoverFor } from "@freelensapp/react-testing-library-discovery";
import { beforeEach, describe, expect, it } from "vitest";
import { getApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";

import type { Discover } from "@freelensapp/react-testing-library-discovery";

import type { RenderResult } from "@testing-library/react";

import type { ApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";

describe("preferences - navigation to marketplace preferences", () => {
  let applicationBuilder: ApplicationBuilder;

  beforeEach(() => {
    applicationBuilder = getApplicationBuilder();
  });

  describe("given in preferences, when rendered", () => {
    let rendered: RenderResult;
    let discover: Discover;

    beforeEach(async () => {
      applicationBuilder.beforeWindowStart(() => {
        applicationBuilder.preferences.navigate();
      });

      rendered = await applicationBuilder.render();
      discover = discoverFor(() => rendered);
    });

    it("offers Marketplace as the first tab of the group for extensions", () => {
      const { discovered } = discover.getSingleElement("preference-tab-group", "extensions-tab-group");
      const [first] = discovered.querySelectorAll("[data-preference-tab-link-test]");

      expect(first?.getAttribute("data-preference-tab-link-test")).toBe("marketplace");
    });

    it("keeps the settings of the marketplace off the application page", () => {
      expect(rendered.container.querySelector("#marketplaceIndexUrl")).toBeNull();
      expect(rendered.container.querySelector("#extensionRegistryUrl")).toBeNull();
    });

    describe("when navigating to marketplace preferences using navigation", () => {
      beforeEach(() => {
        applicationBuilder.preferences.navigation.click("marketplace");
      });

      it("renders", () => {
        expect(rendered.container).toMatchSnapshot();
      });

      it("shows the marketplace index before the extension registry", () => {
        const { discovered } = discover.getSingleElement("preference-page", "marketplace-page");
        const sections = [...discovered.querySelectorAll("section[id]")].map(({ id }) => id);

        expect(sections).toEqual(["marketplaceIndexUrl", "extensionRegistryUrl"]);
      });
    });
  });
});
