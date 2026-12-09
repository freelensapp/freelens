/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { MessageChannel, RequestChannel } from "@freelensapp/messaging";

export interface RawTemplate {
  label: string;
  value: string;
}

export interface RawTemplates {
  label: string;
  options: RawTemplate[];
}

/**
 * The templates of the user's templates folder, grouped by the folder they are in. Asking for them
 * starts the main process watching the folder, so that it does nothing until a frame needs them.
 */
export const initialUserResourceTemplatesChannel: RequestChannel<void, RawTemplates[]> = {
  id: "initial-user-resource-templates",
};

/**
 * Every change of the grouped templates, sent to all frames once the folder is watched.
 */
export const userResourceTemplatesUpdateChannel: MessageChannel<RawTemplates[]> = {
  id: "user-resource-templates-update",
};
