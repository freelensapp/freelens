/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Pod } from "@freelensapp/kube-object";
import { render, screen } from "@testing-library/react";
import React from "react";
import { describe, expect, it } from "vitest";
import { podsStatusColumnInjectable } from "../pods-status-column.injectable";

import type { PodStatus } from "@freelensapp/kube-object";

const column = podsStatusColumnInjectable.instantiate(undefined as never);

const podWith = (status: Partial<PodStatus>, initContainers: string[] = []) =>
  new Pod({
    apiVersion: "v1",
    kind: "Pod",
    metadata: {
      name: "app",
      namespace: "default",
      resourceVersion: "1",
      selfLink: "/api/v1/namespaces/default/pods/app",
      uid: "pod-uid",
    },
    spec: {
      containers: [{ name: "app" }],
      initContainers: initContainers.map((name) => ({ name })),
    },
    status: status as PodStatus,
  });

const contentOf = (pod: Pod) => column.content(pod) as { title: React.ReactNode; className: string };

describe("pods status column", () => {
  it("cuts a long reason off with its full text on hover", () => {
    const pod = podWith({
      phase: "Pending",
      containerStatuses: [
        {
          name: "app",
          state: { waiting: { reason: "CreateContainerConfigError", message: "" } },
          ready: false,
          restartCount: 0,
          image: "app",
          imageID: "",
        },
      ],
    });

    render(<>{contentOf(pod).title}</>);

    expect(screen.getByText("CreateContainerConfigError")).toHaveAttribute("title", "CreateContainerConfigError");
    expect(screen.getByText("CreateContainerConfigError")).toHaveClass("truncate");
    expect(contentOf(pod).className).toBe("create-container-config-error");
  });

  it("colors the progress of the init containers as pending", () => {
    const pod = podWith(
      {
        phase: "Pending",
        initContainerStatuses: [
          {
            name: "migrate",
            state: { running: { startedAt: "" } },
            ready: false,
            restartCount: 0,
            image: "migrate",
            imageID: "",
          },
        ],
      },
      ["migrate", "seed"],
    );

    expect(column.content(pod)).toMatchObject({ className: "pending" });
    render(<>{contentOf(pod).title}</>);
    expect(screen.getByText("Init:0/2")).toBeInTheDocument();
  });
});
