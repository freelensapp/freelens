/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { TextDecoder as TextDecoderNode, TextEncoder } from "node:util";
import { enableMapSet, setAutoFreeze } from "immer";
import { configure } from "mobx";
import { act } from "react";
import { fetch as undiciFetch } from "undici";
import { vi } from "vitest";
import { setAsyncComputedSettler } from "./common/utils/async-computed";

import type * as K8slensTooltip from "@freelensapp/tooltip";

configure({
  // Needed because we want to use vi.spyOn()
  // ref https://github.com/mobxjs/mobx/issues/2784
  safeDescriptors: false,
  enforceActions: "never",
});

setAutoFreeze(false); // allow to merge mobx observables
enableMapSet(); // allow to merge maps and sets

// React runs the handlers of a native click synchronously, outside act(), unlike the fireEvent of
// Testing Library; the updates they cause then render later, and warn for each component. A test
// in the node environment has no DOM to click.
if (typeof HTMLElement !== "undefined") {
  // Testing Library turns the act() environment off while waitFor() and findBy*() poll, and React
  // then warns about act() itself rather than about updates outside it.
  const actWhenSupported = (update: () => void) => {
    if ((globalThis as { IS_REACT_ACT_ENVIRONMENT?: boolean }).IS_REACT_ACT_ENVIRONMENT) {
      act(update);
    } else {
      update();
    }
  };

  const nativeClick = HTMLElement.prototype.click;

  HTMLElement.prototype.click = function click(this: HTMLElement) {
    actWhenSupported(() => nativeClick.call(this));
  };

  setAsyncComputedSettler(actWhenSupported);
}

process.on("unhandledRejection", (err: any) => {
  console.error(err ?? "Test failed without explicit error");
});

global.fetch = undiciFetch as unknown as typeof fetch;

global.TextEncoder = TextEncoder as unknown as typeof global.TextEncoder;
global.TextDecoder = TextDecoderNode as unknown as typeof TextDecoder;

global.ResizeObserver = class {
  observe = () => {};
  unobserve = () => {};
  disconnect = () => {};
};

vi.mock("./renderer/components/monaco-editor/monaco-editor");
vi.mock("@freelensapp/tooltip", async (importOriginal) => ({
  ...(await importOriginal<typeof K8slensTooltip>()),
  withTooltip: ((Target) =>
    ({ tooltip, tooltipOverrideDisabled, tooltipFormatters, ...props }: any) => {
      if (tooltip) {
        const testId = props["data-testid"];

        return (
          <>
            <Target {...props} />
            <div data-testid={testId && `tooltip-content-for-${testId}`}>{tooltip.children || tooltip}</div>
          </>
        );
      }

      return <Target {...props} />;
    }) as typeof K8slensTooltip.withTooltip,
}));
// monaco-editor is replaced with __mocks__/monaco-editor.ts through a resolve
// alias in the root vitest.config.mts: its package has no Node-resolvable
// entry, so neither externalization nor vi.mock automocking can load it.
//
// The injectable files for getDiForUnitTesting are collected with
// import.meta.glob inside src/{main,renderer}/getDiForUnitTesting themselves,
// so they load through Vite's transform pipeline instead of native require.
