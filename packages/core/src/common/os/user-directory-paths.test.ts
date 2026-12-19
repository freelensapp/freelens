/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { tmpdir } from "node:os";
import path from "node:path";
import { beforeEach, describe, expect, it } from "vitest";
import directoryForIntegrationTestingInjectable from "../../main/app-paths/directory-for-integration-testing/directory-for-integration-testing.injectable";
import { getDiForUnitTesting } from "../../main/getDiForUnitTesting";
import setupUserDirectoryPathsInjectable from "../../main/user-directory-paths/setup-user-directory-paths.injectable";
import { getApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";
import appNameInjectable from "../vars/app-name.injectable";
import userInfoInjectable from "../vars/user-info.injectable";
import homeDirectoryPathInjectable from "./home-directory-path.injectable";
import kubeDirectoryPathInjectable from "./kube-directory-path.injectable";
import userDirectoryPathsStateInjectable from "./user-directory-paths-state.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

import type { ApplicationBuilder } from "../../renderer/components/test-utils/get-application-builder";

const userInfoWithHome = (homedir: string) => ({
  gid: 1,
  homedir,
  shell: "bash",
  uid: 2,
  username: "some-user-name",
});

describe("user directory paths", () => {
  describe("in main", () => {
    let di: DiContainer;

    beforeEach(() => {
      di = getDiForUnitTesting();
      di.unoverride(userDirectoryPathsStateInjectable);
      di.override(userInfoInjectable, () => userInfoWithHome("/some-user-home"));
    });

    it("throws when the home directory is read before the state is set", () => {
      expect(() => di.inject(homeDirectoryPathInjectable)).toThrow(
        "Tried to get user directory paths before state is set.",
      );
    });

    it("throws when the kube directory is read before the state is set", () => {
      expect(() => di.inject(kubeDirectoryPathInjectable)).toThrow(
        "Tried to get user directory paths before state is set.",
      );
    });

    it("throws when the state is set twice", () => {
      di.inject(setupUserDirectoryPathsInjectable).run();

      expect(() => di.inject(setupUserDirectoryPathsInjectable).run()).toThrow(
        "Tried to overwrite existing state of user directory paths.",
      );
    });

    describe("when not integration testing", () => {
      beforeEach(() => {
        di.override(directoryForIntegrationTestingInjectable, () => undefined);
        di.inject(setupUserDirectoryPathsInjectable).run();
      });

      it("the home directory is the home of the user", () => {
        expect(di.inject(homeDirectoryPathInjectable)).toBe("/some-user-home");
      });

      it("the kube directory is .kube in the home of the user", () => {
        expect(di.inject(kubeDirectoryPathInjectable)).toBe(path.join("/some-user-home", ".kube"));
      });
    });

    describe("when integration testing in the temporary directory", () => {
      let directoryForIntegrationTesting: string;

      beforeEach(() => {
        directoryForIntegrationTesting = path.join(tmpdir(), "some-integration-testing");
        di.override(directoryForIntegrationTestingInjectable, () => directoryForIntegrationTesting);
        di.inject(setupUserDirectoryPathsInjectable).run();
      });

      it("the home directory is in the directory for integration testing", () => {
        expect(di.inject(homeDirectoryPathInjectable)).toBe(
          path.join(directoryForIntegrationTesting, di.inject(appNameInjectable), "home"),
        );
      });

      it("the kube directory is still .kube in the home of the user", () => {
        expect(di.inject(kubeDirectoryPathInjectable)).toBe(path.join("/some-user-home", ".kube"));
      });
    });

    describe("when integration testing outside the temporary directory", () => {
      beforeEach(() => {
        di.override(directoryForIntegrationTestingInjectable, () => "/some-integration-testing-outside-temp");
        di.inject(setupUserDirectoryPathsInjectable).run();
      });

      it("the home directory is the home of the user", () => {
        expect(di.inject(homeDirectoryPathInjectable)).toBe("/some-user-home");
      });

      it("the kube directory is .kube in the home of the user", () => {
        expect(di.inject(kubeDirectoryPathInjectable)).toBe(path.join("/some-user-home", ".kube"));
      });
    });
  });

  describe.each([
    ["the root frame", false],
    ["a cluster frame", true],
  ])("in %s", (_, isClusterFrame) => {
    let builder: ApplicationBuilder;

    beforeEach(() => {
      builder = getApplicationBuilder();

      if (isClusterFrame) {
        builder.setEnvironmentToClusterFrame();
      }

      // Different from the global override of the state, so that the frame shows what main sent.
      builder.beforeApplicationStart(({ mainDi }) => {
        mainDi.override(userInfoInjectable, () => userInfoWithHome("/some-other-home"));
      });
    });

    describe("normally", () => {
      let windowDi: DiContainer;

      beforeEach(async () => {
        await builder.render();
        windowDi = builder.applicationWindow.only.di;
      });

      it("the frame gets the home directory of main", () => {
        expect(windowDi.inject(homeDirectoryPathInjectable)).toBe("/some-other-home");
        expect(builder.mainDi.inject(homeDirectoryPathInjectable)).toBe("/some-other-home");
      });

      it("the frame gets the kube directory of main", () => {
        expect(windowDi.inject(kubeDirectoryPathInjectable)).toBe(path.join("/some-other-home", ".kube"));
        expect(builder.mainDi.inject(kubeDirectoryPathInjectable)).toBe(path.join("/some-other-home", ".kube"));
      });
    });

    // The cluster frame of the application builder writes its cluster to the store in the directory for
    // user data before a test can move that directory, so only the root frame runs with integration testing.
    describe.runIf(!isClusterFrame)("when integration testing", () => {
      let windowDi: DiContainer;
      let directoryForIntegrationTesting: string;

      beforeEach(async () => {
        directoryForIntegrationTesting = path.join(tmpdir(), "some-integration-testing");

        builder.beforeApplicationStart(({ mainDi }) => {
          mainDi.override(directoryForIntegrationTestingInjectable, () => directoryForIntegrationTesting);
        });

        await builder.render();
        windowDi = builder.applicationWindow.only.di;
      });

      it("the frame gets the home directory of main in the directory for integration testing", () => {
        expect(windowDi.inject(homeDirectoryPathInjectable)).toBe(
          path.join(directoryForIntegrationTesting, builder.mainDi.inject(appNameInjectable), "home"),
        );
      });

      it("the frame gets the kube directory of main, outside the directory for integration testing", () => {
        expect(windowDi.inject(kubeDirectoryPathInjectable)).toBe(path.join("/some-other-home", ".kube"));
      });
    });
  });
});
