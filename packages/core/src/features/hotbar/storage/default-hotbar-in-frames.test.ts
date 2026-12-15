/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { runInAction } from "mobx";
import { beforeEach, describe, expect, it } from "vitest";
import { getApplicationBuilder } from "../../../renderer/components/test-utils/get-application-builder";
import activeHotbarIdInjectable from "./common/active-id.injectable";
import hotbarsStateInjectable from "./common/state.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

import type { ApplicationBuilder } from "../../../renderer/components/test-utils/get-application-builder";

const hotbarsOf = (di: DiContainer) => ({
  ids: [...di.inject(hotbarsStateInjectable).keys()],
  activeHotbarId: di.inject(activeHotbarIdInjectable).get(),
});

describe("the hotbars of a profile without hotbars, in every frame", () => {
  let builder: ApplicationBuilder;
  let otherWindowDi: DiContainer;

  beforeEach(async () => {
    builder = getApplicationBuilder();

    await builder.render();

    const otherWindow = builder.applicationWindow.create("some-other-window");

    await otherWindow.start();
    otherWindowDi = otherWindow.di;
  });

  it("main has one Default hotbar", () => {
    const hotbars = [...builder.mainDi.inject(hotbarsStateInjectable).values()];

    expect(hotbars.map((hotbar) => hotbar.name.get())).toEqual(["Default"]);
  });

  it("the first frame gets main's Default hotbar, with its id, rather than building its own", () => {
    expect(hotbarsOf(builder.applicationWindow.get("first-application-window").di)).toEqual(hotbarsOf(builder.mainDi));
  });

  it("a frame opened later gets main's Default hotbar too", () => {
    expect(hotbarsOf(otherWindowDi)).toEqual(hotbarsOf(builder.mainDi));
  });

  it("a frame opened later gets a change made in another frame", async () => {
    const firstWindowDi = builder.applicationWindow.get("first-application-window").di;
    const [defaultHotbar] = firstWindowDi.inject(hotbarsStateInjectable).values();

    runInAction(() => {
      defaultHotbar.name.set("Renamed in the first frame");
    });

    const lateWindow = builder.applicationWindow.create("some-late-window");

    await lateWindow.start();

    expect([...lateWindow.di.inject(hotbarsStateInjectable).values()].map((hotbar) => hotbar.name.get())).toEqual([
      "Renamed in the first frame",
    ]);
    expect([...otherWindowDi.inject(hotbarsStateInjectable).values()].map((hotbar) => hotbar.name.get())).toEqual([
      "Renamed in the first frame",
    ]);
  });
});
