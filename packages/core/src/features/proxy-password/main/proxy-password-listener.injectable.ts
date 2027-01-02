/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getRequestChannelListenerInjectable } from "@freelensapp/messaging";
import { respondWithSecretStatus } from "../../address-bound-secrets/main/address-bound-secrets";
import clustersStateInjectable from "../../cluster/storage/common/state.injectable";
import { proxyPasswordChannel } from "../common/channel";
import proxyPasswordsInjectable from "./proxy-passwords.injectable";

const proxyPasswordListenerInjectable = getRequestChannelListenerInjectable({
  id: "proxy-password-listener",
  channel: proxyPasswordChannel,
  getHandler: (di) => {
    const passwords = di.inject(proxyPasswordsInjectable);
    const clustersState = di.inject(clustersStateInjectable);

    return (request) =>
      respondWithSecretStatus(async () => {
        const { owner } = request;

        if (owner.kind !== "application" && !clustersState.has(owner.clusterId)) {
          throw new Error("Unknown cluster");
        }

        switch (request.operation) {
          case "status":
            return passwords.getStatus(owner, request.url);
          case "set":
            await passwords.set(owner, request.url, request.password);

            return { isAvailable: true, isStored: true };
          case "delete":
            await passwords.delete(owner);

            return { isAvailable: await passwords.isAvailable(), isStored: false };
        }
      });
  },
});

export default proxyPasswordListenerInjectable;
