/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "@testing-library/jest-dom/vitest";
import { PersistentVolume } from "@freelensapp/kube-object";
import { beforeEach, describe, expect, it } from "vitest";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import storesAndApisCanBeCreatedInjectable from "../../../stores-apis-can-be-created.injectable";
import { renderFor } from "../../test-utils/renderFor";
import persistentVolumeStoreInjectable from "../store.injectable";
import { VolumeDetailsList } from "../volume-details-list";

import type { DiRender } from "../../test-utils/renderFor";
import type { PersistentVolumeStore } from "../store";

const volumes = (count: number) =>
  Array.from(
    { length: count },
    (_, index) =>
      new PersistentVolume({
        apiVersion: "v1",
        kind: "PersistentVolume",
        metadata: {
          name: `some-volume-${index}`,
          resourceVersion: "1",
          selfLink: `/api/v1/persistentvolumes/some-volume-${index}`,
          uid: `some-volume-uid-${index}`,
        },
        spec: { capacity: { storage: "1Gi" }, storageClassName: "some-class" },
        status: { phase: "Bound" },
      }),
  );

describe("<VolumeDetailsList />", () => {
  let render: DiRender;

  beforeEach(() => {
    const di = getDiForUnitTesting();

    di.override(storesAndApisCanBeCreatedInjectable, () => true);
    di.override(persistentVolumeStoreInjectable, () => ({ isLoaded: true }) as unknown as PersistentVolumeStore);

    render = renderFor(di);
  });

  it("shows up to 20 volumes as the rows of a plain table", () => {
    const result = render(<VolumeDetailsList persistentVolumes={volumes(20)} />);

    expect(result.container.querySelector(".VolumeDetailsList .VirtualList")).toBeNull();
    expect(result.container.querySelectorAll(".VolumeDetailsList .TableRow")).toHaveLength(20);
  });

  // A scrollable table is a box of its own that the flex column of the details
  // shrinks to no height at all, which hides every row of the plain table.
  it("does not make the table a scrolling box of its own", () => {
    const result = render(<VolumeDetailsList persistentVolumes={volumes(20)} />);

    expect(result.container.querySelector(".VolumeDetailsList .Table")).not.toHaveClass("scrollable");
  });

  // The box around the table takes the height of its list, as the stylesheet
  // gives it none; jsdom has no layout, so the application shows the box.
  it("scrolls more than 20 volumes inside a list 20 rows tall", () => {
    const result = render(<VolumeDetailsList persistentVolumes={volumes(21)} />);
    const list = result.container.querySelector<HTMLElement>(".VolumeDetailsList .Table.virtual .VirtualList .list");

    expect(list?.style.height).toBe(`${20 * 33}px`);
  });
});
