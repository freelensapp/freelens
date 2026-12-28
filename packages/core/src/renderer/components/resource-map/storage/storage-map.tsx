/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { ResourceMapPage } from "../resource-map-page";
import { storageMapKinds } from "./storage-map-kinds";

export const StorageMap = () => <ResourceMapPage section="storage" kinds={storageMapKinds} />;
