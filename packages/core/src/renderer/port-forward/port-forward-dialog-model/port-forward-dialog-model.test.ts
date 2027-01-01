/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it, vi } from "vitest";
import { PortForwardDialogModel } from "./port-forward-dialog-model";

import type { ForwardedPort } from "../port-forward-item";

const portForward: ForwardedPort = {
  kind: "pod",
  namespace: "default",
  name: "web",
  port: 8080,
  forwardPort: 0,
};

describe("PortForwardDialogModel", () => {
  it("calls the onClose given to open() once the dialog is closed", () => {
    const model = new PortForwardDialogModel();
    const dataSeenByOnClose: unknown[] = [];
    const onClose = vi.fn(() => {
      dataSeenByOnClose.push(model.data.get());
    });

    model.open(portForward, { openInBrowser: false, onClose });
    model.close();

    expect(onClose).toHaveBeenCalledTimes(1);
    expect(dataSeenByOnClose).toEqual([undefined]);
  });

  it("calls onClose only once when the dialog is closed twice", () => {
    const model = new PortForwardDialogModel();
    const onClose = vi.fn();

    model.open(portForward, { openInBrowser: false, onClose });
    model.close();
    model.close();

    expect(onClose).toHaveBeenCalledTimes(1);
  });
});
