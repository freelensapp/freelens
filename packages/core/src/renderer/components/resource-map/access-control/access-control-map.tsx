/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ResourceMapPage } from "../resource-map-page";
import { accessControlMapKinds } from "./access-control-map-kinds";

export const AccessControlMap = () => <ResourceMapPage section="access-control" kinds={accessControlMapKinds} />;
