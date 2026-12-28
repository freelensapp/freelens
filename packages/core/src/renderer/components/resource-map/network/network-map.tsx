/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ResourceMapPage } from "../resource-map-page";
import { networkMapKinds } from "./network-map-kinds";

export const NetworkMap = () => <ResourceMapPage section="network" kinds={networkMapKinds} />;
