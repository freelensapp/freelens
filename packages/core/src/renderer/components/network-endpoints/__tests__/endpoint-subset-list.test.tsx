/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "@testing-library/jest-dom/vitest";
import { Endpoints } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import { renderFor } from "../../test-utils/renderFor";
import { EndpointSubsetList } from "../endpoint-subset-list";

import type { EndpointAddress, EndpointSubset } from "@freelensapp/kube-object";

import type { DiRender } from "../../test-utils/renderFor";

const endpoint = new Endpoints({
  apiVersion: "v1",
  kind: "Endpoints",
  metadata: {
    name: "some-service",
    namespace: "default",
    resourceVersion: "1",
    selfLink: "/api/v1/namespaces/default/endpoints/some-service",
    uid: "some-endpoints-uid",
  },
});

const addresses = (count: number, offset = 0): EndpointAddress[] =>
  Array.from({ length: count }, (_, index) => ({
    ip: `10.0.${Math.floor((offset + index) / 250)}.${(offset + index) % 250}`,
  }));

const subset = (ready: number, notReady: number): Required<EndpointSubset> => ({
  addresses: addresses(ready),
  notReadyAddresses: addresses(notReady, ready),
  ports: [{ port: 80, protocol: "TCP" }],
});

describe("<EndpointSubsetList />", () => {
  let render: DiRender;

  beforeEach(() => {
    render = renderFor(getDiForUnitTesting());
  });

  it("shows up to 20 addresses as the rows of a plain table", () => {
    const result = render(<EndpointSubsetList subset={subset(20, 20)} endpoint={endpoint} />);

    expect(result.container.querySelector(".EndpointSubsetList .VirtualList")).toBeNull();
  });

  // The box around each table takes the height of its list, as the stylesheet
  // gives it none; jsdom has no layout, so the application shows the box.
  it("scrolls more than 20 addresses inside lists 20 rows tall", () => {
    const result = render(<EndpointSubsetList subset={subset(21, 21)} endpoint={endpoint} />);
    const lists = [...result.container.querySelectorAll<HTMLElement>(".EndpointSubsetList .VirtualList .list")];

    expect(lists.map((list) => list.style.height)).toEqual([`${20 * 33}px`, `${20 * 33}px`]);
  });

  it("draws the rows of the addresses in the virtual lists", () => {
    const result = render(<EndpointSubsetList subset={subset(21, 21)} endpoint={endpoint} />);
    const [ready, notReady] = [...result.container.querySelectorAll<HTMLElement>(".EndpointSubsetList .VirtualList")];

    expect(ready.querySelectorAll(".TableRow")).toHaveLength(21);
    expect(ready).toHaveTextContent("10.0.0.20");
    expect(notReady.querySelectorAll(".TableRow")).toHaveLength(21);
    expect(notReady).toHaveTextContent("10.0.0.41");
  });
});
