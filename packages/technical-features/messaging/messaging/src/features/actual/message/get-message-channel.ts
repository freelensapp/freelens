/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { MessageChannel } from "./message-channel-listener-injection-token";

export const getMessageChannel = <Request>(id: string): MessageChannel<Request> => ({
  id,
});
