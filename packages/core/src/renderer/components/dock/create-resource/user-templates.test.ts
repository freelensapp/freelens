/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { requestFromChannelInjectionToken } from "@freelensapp/messaging";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { initialUserResourceTemplatesChannel } from "../../../../features/user-resource-templates/common/channels";
import userResourceTemplatesUpdateListenerInjectable from "../../../../features/user-resource-templates/renderer/update-listener.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import userCreateResourceTemplatesInjectable from "./user-templates.injectable";

import type { DiContainer } from "@ogre-tools/injectable";

import type { RawTemplates } from "../../../../features/user-resource-templates/common/channels";

const fromRequest: RawTemplates[] = [{ label: "ungrouped", options: [{ label: "pod", value: "kind: Pod\n" }] }];
const fromMessage: RawTemplates[] = [{ label: "ungrouped", options: [{ label: "pod", value: "kind: Pod\nx: 1\n" }] }];

describe("user resource templates in the renderer", () => {
  let di: DiContainer;
  let requestFromChannel: ReturnType<typeof vi.fn>;
  let answer: (templates: RawTemplates[]) => void;

  const receiveMessage = (templates: RawTemplates[]) =>
    di.inject(userResourceTemplatesUpdateListenerInjectable).handler(templates);

  beforeEach(() => {
    di = getDiForUnitTesting();
    requestFromChannel = vi.fn(
      () =>
        new Promise<RawTemplates[]>((resolve) => {
          answer = resolve;
        }),
    );
    di.override(requestFromChannelInjectionToken, () => requestFromChannel as never);
  });

  it("asks the main process for the templates when first used", () => {
    di.inject(userCreateResourceTemplatesInjectable);

    expect(requestFromChannel).toHaveBeenCalledWith(initialUserResourceTemplatesChannel);
  });

  it("shows the templates of the answer", async () => {
    const templates = di.inject(userCreateResourceTemplatesInjectable);

    answer(fromRequest);

    await vi.waitFor(() => expect(templates.get()).toEqual(fromRequest));
  });

  it("shows the templates of every message after the answer", async () => {
    const templates = di.inject(userCreateResourceTemplatesInjectable);

    answer(fromRequest);
    await vi.waitFor(() => expect(templates.get()).toEqual(fromRequest));

    receiveMessage(fromMessage);

    expect(templates.get()).toEqual(fromMessage);
  });

  it("keeps a message that came before the answer", async () => {
    const templates = di.inject(userCreateResourceTemplatesInjectable);

    receiveMessage(fromMessage);
    answer(fromRequest);
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(templates.get()).toEqual(fromMessage);
  });
});
