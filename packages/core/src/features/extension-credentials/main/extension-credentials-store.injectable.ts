/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { getInjectable } from "@ogre-tools/injectable";
import { extensionCredentialsBackendInjectionToken } from "../common/extension-credentials-backend-injection-token";
import createCredentialsStoreInjectable from "./create-credentials-store.injectable";

const extensionCredentialsStoreInjectable = getInjectable({
  id: "extension-credentials-store",
  instantiate: (di) => di.inject(createCredentialsStoreInjectable)("extension-credentials"),
  injectionToken: extensionCredentialsBackendInjectionToken,
});

export default extensionCredentialsStoreInjectable;
