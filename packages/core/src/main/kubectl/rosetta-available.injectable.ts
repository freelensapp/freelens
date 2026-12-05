/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import execFileInjectable from "../../common/fs/exec-file.injectable";
import platformInjectable from "../../common/vars/platform.injectable";
import processArchInjectable from "../../common/vars/process-arch.injectable";

/**
 * Whether this Mac can run an x86_64 binary through Rosetta 2.
 *
 * The answer comes from translating a tiny universal binary rather than from
 * looking for Rosetta's files: a Mac whose runtime is damaged or removed must
 * report unavailable, because a downloaded amd64 kubectl would then fail to
 * start. The result is cached for the process, since Rosetta is installed
 * outside Freelens and a restart is an acceptable way to pick it up.
 */
export type IsRosettaAvailable = () => Promise<boolean>;

const isRosettaAvailableInjectable = getInjectable({
  id: "is-rosetta-available",

  instantiate: (di): IsRosettaAvailable => {
    const platform = di.inject(platformInjectable);
    const processArch = di.inject(processArchInjectable);
    const execFile = di.inject(execFileInjectable);

    let availability: Promise<boolean> | undefined;

    return () => {
      if (platform !== "darwin" || processArch !== "arm64") {
        return Promise.resolve(false);
      }

      availability ??= execFile("/usr/bin/arch", ["-x86_64", "/usr/bin/true"]).then(
        ({ callWasSuccessful }) => callWasSuccessful,
      );

      return availability;
    };
  },

  causesSideEffects: true,
});

export default isRosettaAvailableInjectable;
