/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import type { LabelMatchExpression, LabelSelector } from "@freelensapp/kube-object";

function formatExpression(expression: LabelMatchExpression): string {
  switch (expression.operator) {
    case "In":
      return `${expression.key} in (${expression.values.join(", ")})`;
    case "NotIn":
      return `${expression.key} notin (${expression.values.join(", ")})`;
    case "Exists":
      return expression.key;
    case "DoesNotExist":
      return `!${expression.key}`;
  }
}

/**
 * The requirements of a label selector in the syntax of `kubectl get --selector`, one per entry.
 * An empty list means the selector matches everything.
 */
export function formatLabelSelector(selector: LabelSelector): string[] {
  return [
    ...Object.entries(selector.matchLabels ?? {}).map(([key, value]) => `${key}=${value ?? ""}`),
    ...(selector.matchExpressions ?? []).map(formatExpression),
  ];
}
