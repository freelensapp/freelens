/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import { getDiForUnitTesting } from "../../../../main/getDiForUnitTesting";
import extensionDiscoveryInjectable from "./extension-discovery.injectable";
import handleUninstallExtensionInjectable from "./handle-uninstall-extension.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

describe("uninstalling an extension a renderer asks for", () => {
  let di: DiContainer;
  let uninstallExtension: ReturnType<typeof vi.fn>;

  const request = (extensionId: string) => di.inject(handleUninstallExtensionInjectable).handler(extensionId);

  beforeEach(() => {
    di = getDiForUnitTesting();
    uninstallExtension = vi.fn(async () => {});
    di.override(extensionDiscoveryInjectable, () => ({ uninstallExtension }) as never);
  });

  it("uninstalls the extension with the discovery of main", async () => {
    expect(await request("some-extension-id")).toEqual({ callWasSuccessful: true });
    expect(uninstallExtension).toHaveBeenCalledWith("some-extension-id");
  });

  it("answers with the message of the error when uninstalling fails", async () => {
    uninstallExtension.mockRejectedValue(new Error("EACCES: permission denied, rmdir '/some/extension'"));

    expect(await request("some-extension-id")).toEqual({
      callWasSuccessful: false,
      error: "EACCES: permission denied, rmdir '/some/extension'",
    });
  });
});
