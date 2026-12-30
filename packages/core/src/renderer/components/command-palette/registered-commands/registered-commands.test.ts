/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { noop } from "@freelensapp/utilities";
import { computed } from "mobx";
import { beforeEach, describe, expect, it } from "vitest";
import rendererExtensionsInjectable from "../../../../extensions/renderer-extensions.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import internalCommandsInjectable from "./internal-commands.injectable";
import registeredCommandsInjectable from "./registered-commands.injectable";
import sidebarNavigationCommandsInjectable from "./sidebar-navigation-commands.injectable";

import type { LensRendererExtension } from "../../../../extensions/lens-renderer-extension";
import type { CommandRegistration, InternalCommandRegistration } from "./commands";

describe("command-palette - registered commands", () => {
  let getAliases: (id: string) => string[] | undefined;

  beforeEach(() => {
    const di = getDiForUnitTesting();
    // Not typed as `InternalCommandRegistration`: an untyped extension or
    // internal command may still carry the key at runtime.
    const withAliases = (id: string) =>
      ({ id, title: id, action: noop, aliases: ["some-alias"] }) as CommandRegistration;
    const sidebarCommand: InternalCommandRegistration = {
      id: "some-sidebar-command",
      title: "Some Sidebar Command",
      action: noop,
      aliases: ["sidebar-alias"],
    };

    di.override(internalCommandsInjectable, () => [withAliases("some-internal-command")]);
    di.override(rendererExtensionsInjectable, () =>
      computed(() => [{ commands: [withAliases("some-extension-command")] } as LensRendererExtension]),
    );
    di.override(sidebarNavigationCommandsInjectable, () => computed(() => [sidebarCommand]));

    const commands = di.inject(registeredCommandsInjectable);

    getAliases = (id) => commands.get().get(id)?.aliases;
  });

  it("gives an internal command no aliases, even when it carries some", () => {
    expect(getAliases("some-internal-command")).toEqual([]);
  });

  it("gives an extension command no aliases, even when it carries some", () => {
    expect(getAliases("some-extension-command")).toEqual([]);
  });

  it("keeps the aliases of a command derived from the sidebar", () => {
    expect(getAliases("some-sidebar-command")).toEqual(["sidebar-alias"]);
  });
});
