/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInitializable } from "../../../common/initializable-state/create";

import type { RequestChannel } from "@freelensapp/messaging";

/**
 * A random identifier of this installation of Freelens, kept in its user data. It tells the
 * annotations Freelens writes into a cluster apart from those of other installations, also after a
 * restart, and says nothing about the user or the machine.
 */
export const installationIdInitializable = getInitializable<string>("installation-id");

export const installationIdChannel: RequestChannel<void, string> = {
  id: "installation-id",
};
