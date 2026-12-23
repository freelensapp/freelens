/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { showErrorNotificationInjectable, showSuccessNotificationInjectable } from "@freelensapp/notifications";
import { act, fireEvent, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import requestDownloadPodFileInjectable from "../../../../features/pod-file-download/renderer/request-download-pod-file.injectable";
import activeEntityInjectable from "../../../api/catalog/entity/active.injectable";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import { type DiRender, renderFor } from "../../test-utils/renderFor";
import { PodDownloadFileMenu } from "../pod-download-file-menu";

import type { DiContainer } from "@ogre-tools/injectable";
import type { Mock } from "vitest";

let clickContainer: (container: { name: string }) => void = () => {};

vi.mock("../dialog", () => ({
  __esModule: true,
  Dialog: ({ isOpen, children }: { isOpen: boolean; children: React.ReactNode }) =>
    isOpen ? <div data-testid="dialog">{children}</div> : null,
}));

vi.mock("../pod-menu-item", () => ({
  __esModule: true,
  default: ({ onMenuItemClick }: { onMenuItemClick: (container: { name: string }) => void }) => {
    clickContainer = onMenuItemClick;

    return null;
  },
}));

const podObject = {
  apiVersion: "v1",
  kind: "Pod",
  metadata: {
    name: "test-pod",
    namespace: "default",
    uid: "pod-uid",
    resourceVersion: "1",
    selfLink: "/api/v1/namespaces/default/pods/test-pod",
  },
  spec: { containers: [{ name: "main" }] },
  status: {},
};

describe("pod-download-file-menu", () => {
  let di: DiContainer;
  let render: DiRender;
  let requestDownloadPodFileMock: Mock;
  let showSuccessNotificationMock: Mock;
  let showErrorNotificationMock: Mock;

  beforeEach(() => {
    di = getDiForUnitTesting();

    requestDownloadPodFileMock = vi.fn().mockResolvedValue(undefined);
    showSuccessNotificationMock = vi.fn();
    showErrorNotificationMock = vi.fn();

    di.override(activeEntityInjectable, () => ({ get: () => ({ getId: () => "cluster-1" }) as never }));
    di.override(requestDownloadPodFileInjectable, () => requestDownloadPodFileMock);
    di.override(showSuccessNotificationInjectable, () => showSuccessNotificationMock);
    di.override(showErrorNotificationInjectable, () => showErrorNotificationMock);

    render = renderFor(di);
  });

  it("renders null for a null object", () => {
    const { container } = render(<PodDownloadFileMenu object={null as never} toolbar={false} />);

    expect(container.firstChild).toBeNull();
  });

  it("requests a download with pod, container and remote path", async () => {
    render(<PodDownloadFileMenu object={podObject} toolbar={false} />);

    act(() => clickContainer({ name: "main" }));

    const input = screen.getByPlaceholderText(/Path in container/);

    fireEvent.change(input, { target: { value: "/etc/hostname" } });
    fireEvent.click(screen.getByText("Download"));

    await vi.waitFor(() => {
      expect(requestDownloadPodFileMock).toHaveBeenCalledWith({
        clusterId: "cluster-1",
        namespace: "default",
        podName: "test-pod",
        containerName: "main",
        remotePath: "/etc/hostname",
      });
    });

    expect(showSuccessNotificationMock).toHaveBeenCalled();
  });

  it("shows an error notification when the download fails", async () => {
    requestDownloadPodFileMock.mockRejectedValue(new Error("kubectl cp failed"));

    render(<PodDownloadFileMenu object={podObject} toolbar={false} />);

    act(() => clickContainer({ name: "main" }));
    fireEvent.change(screen.getByPlaceholderText(/Path in container/), { target: { value: "/x" } });
    fireEvent.click(screen.getByText("Download"));

    await vi.waitFor(() => {
      expect(showErrorNotificationMock).toHaveBeenCalled();
    });
  });
});
