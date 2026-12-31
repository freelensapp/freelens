/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { hasTypedProperty, isObject, isString } from "@freelensapp/utilities";

/**
 * The text to show for what a failed load of Kubernetes objects rejected with. That is not always
 * an `Error`: a GET answered 403 rejects with the plain Kubernetes `Status` object.
 */
export const getLoadErrorMessage = (error: unknown): string => {
  if (error instanceof Error) {
    if (error.cause) {
      return `${error.message}: ${getLoadErrorMessage(error.cause)}`;
    }

    return error.message;
  }

  if (isObject(error) && hasTypedProperty(error, "message", isString)) {
    return error.message;
  }

  return `${String(error)}`;
};
