/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import {
  notificationsStoreInjectable,
  showCheckedErrorNotificationInjectable,
  showErrorNotificationInjectable,
  showInfoNotificationInjectable,
  showShortInfoNotificationInjectable,
  showSuccessNotificationInjectable,
} from "@freelensapp/notifications";
import commandOverlayInjectable from "../../renderer/components/command-palette/command-overlay.injectable";
import { ConfirmDialog as _ConfirmDialog } from "../../renderer/components/confirm-dialog";
import confirmInjectable from "../../renderer/components/confirm-dialog/confirm.injectable";
import openConfirmDialogInjectable from "../../renderer/components/confirm-dialog/open.injectable";
import renameTabInjectable from "../../renderer/components/dock/dock/rename-tab.injectable";
import createPodLogsTabInjectable from "../../renderer/components/dock/logs/create-pod-logs-tab.injectable";
import createWorkloadLogsTabInjectable from "../../renderer/components/dock/logs/create-workload-logs-tab.injectable";
import logTabStoreInjectable from "../../renderer/components/dock/logs/tab-store.injectable";
import createTerminalTabInjectable from "../../renderer/components/dock/terminal/create-terminal-tab.injectable";
import sendCommandInjectable from "../../renderer/components/dock/terminal/send-command.injectable";
import terminalStoreInjectable from "../../renderer/components/dock/terminal/store.injectable";
import podStoreInjectable from "../../renderer/components/workloads-pods/store.injectable";
import { asLazyInjectedForExtensionApi, asLazyInjectedFunctionForExtensionApi } from "../extension-api-di";

import type {
  ConfirmDialogBooleanParams,
  ConfirmDialogParams,
  ConfirmDialogProps,
} from "../../renderer/components/confirm-dialog";

// Explicit rather than a star export: the contract is the component and its
// props, not the injectables that give it its default durations.
export { Animate, type AnimateName, type AnimateProps } from "@freelensapp/animate";
export * from "@freelensapp/button";
export { ErrorBoundary, type ErrorBoundaryProps } from "@freelensapp/error-boundary";
export * from "@freelensapp/icon";
export {
  type CreateNotificationOptions,
  type Notification,
  type NotificationId,
  type NotificationMessage,
  NotificationStatus,
  type ShowNotification,
} from "@freelensapp/notifications";

// A type alias instead of a type-only re-export, which rolldown-plugin-dts would
// declare as a value too, although only the instance, `notificationsStore`,
// exists at runtime.
export type NotificationsStore = import("@freelensapp/notifications").NotificationsStore;
// Explicit rather than a star export: the contract is the component, its props
// and the enums the props take, whatever else the module comes to hold.
export {
  ResizeDirection,
  ResizeGrowthDirection,
  ResizeSide,
  ResizingAnchor,
  type ResizingAnchorProps,
} from "@freelensapp/resizing-anchor";
export * from "@freelensapp/spinner";
export * from "@freelensapp/tooltip";
// Explicit rather than a star export: the contract is the component and its
// props only. The parsed data and the request to the main process stay host
// internals.
export {
  SecretCertificates,
  type SecretCertificatesProps,
} from "../../features/secret-certificates/renderer/secret-certificates";
export * from "../../renderer/components/add-remove-buttons";
export * from "../../renderer/components/avatar";
export * from "../../renderer/components/badge";
export { Card, type CardProps } from "../../renderer/components/card";
export * from "../../renderer/components/chart";
export * from "../../renderer/components/checkbox";
// Explicit rather than a star export: the contract is the components and their
// props. The color picker they are built on stays an implementation detail.
export {
  ColorSwatch,
  ColorSwatchGroup,
  type ColorSwatchGroupProps,
  type ColorSwatchProps,
  CustomColorSwatch,
  type CustomColorSwatchProps,
} from "../../renderer/components/color-swatch/color-swatch";
// Explicit rather than a star export: the contract is the component and its
// props, not how long it shows that the text was copied.
export {
  CopyToClipboardIcon,
  type CopyToClipboardIconProps,
} from "../../renderer/components/copy-to-clipboard/copy-to-clipboard-icon";
export { CopyableInput, type CopyableInputProps } from "../../renderer/components/copyable-input/copyable-input";
export {
  CopyableMonacoEditor,
  type CopyableMonacoEditorProps,
} from "../../renderer/components/copyable-monaco-editor/copyable-monaco-editor";
export * from "../../renderer/components/countdown";
export * from "../../renderer/components/dialog";
export * from "../../renderer/components/drawer";
export * from "../../renderer/components/dropdown";
export * from "../../renderer/components/duration";
export * from "../../renderer/components/editable-list";
export * from "../../renderer/components/events";
export * from "../../renderer/components/file-picker";
export * from "../../renderer/components/gutter";
export * from "../../renderer/components/horizontal-line";
export * from "../../renderer/components/image-reference";
export * from "../../renderer/components/input";
export * from "../../renderer/components/item-object-list";
export * from "../../renderer/components/kube-object";
export * from "../../renderer/components/kube-object-conditions";
export * from "../../renderer/components/kube-object-details";
export * from "../../renderer/components/kube-object-link";
export * from "../../renderer/components/kube-object-list-layout";
export * from "../../renderer/components/kube-object-menu";
export * from "../../renderer/components/kube-object-meta";
export * from "../../renderer/components/layout/main-layout";
export * from "../../renderer/components/layout/page-layout";
export * from "../../renderer/components/layout/setting-layout";
export * from "../../renderer/components/layout/sub-title";
export * from "../../renderer/components/layout/tab-layout";
export * from "../../renderer/components/layout/wizard-layout";
export * from "../../renderer/components/line-progress";
export * from "../../renderer/components/locale-date";
export * from "../../renderer/components/map";
export * from "../../renderer/components/markdown-viewer";
export * from "../../renderer/components/maybe-link";
export * from "../../renderer/components/menu";
export {
  type MonacoCustomTheme,
  MonacoEditor,
  type MonacoEditorId,
  type MonacoEditorProps,
  type MonacoTheme,
} from "../../renderer/components/monaco-editor";
export * from "../../renderer/components/namespaces/namespace-select";
// Explicit rather than a star export: the module also exports its uninjected
// component and its dependency bag (`NamespaceSelectBadgeNonInjected`,
// `Dependencies`), which are host internals and not API (#2478).
export {
  NamespaceSelectBadge,
  type NamespaceSelectBadgeProps,
} from "../../renderer/components/namespaces/namespace-select-badge";
export * from "../../renderer/components/namespaces/namespace-select-filter";
export * from "../../renderer/components/no-items";
// Explicit rather than a star export: the contract is the components and their
// props, not the hook that keeps the order or the drag-and-drop library.
export { OrderableItem, type OrderableItemProps } from "../../renderer/components/orderable-list/orderable-item";
export { OrderableList, type OrderableListProps } from "../../renderer/components/orderable-list/orderable-list";
// Explicit rather than a star export: the contract is the two cards, the chart
// that takes the props of the status card, and their props, whatever else the
// module comes to hold.
export {
  CapacityCard,
  type CapacityCardLabels,
  type CapacityCardProps,
  StatusCard,
  type StatusCardProps,
  type StatusCardStatus,
  type StatusCardTone,
  StatusChart,
  type StatusChartProps,
} from "../../renderer/components/overview-cards";
export * from "../../renderer/components/path-picker";
export * from "../../renderer/components/radio";
export * from "../../renderer/components/render-delay";
// Explicit rather than a star export: the contract is the component and the
// types of its props, none of which names a type of the canvas or of the
// layout, nor the graph that the map is drawn from.
export {
  ResourceMap,
  type ResourceMapExpand,
  type ResourceMapExpectations,
  type ResourceMapExpected,
  type ResourceMapGroupBy,
  type ResourceMapKind,
  type ResourceMapKindRef,
  type ResourceMapLane,
  type ResourceMapLanePlace,
  type ResourceMapObjectClick,
  type ResourceMapObjectRef,
  type ResourceMapProps,
  type ResourceMapRelated,
  type ResourceMapScope,
  type ResourceMapStatus,
  type ResourceMapStyle,
} from "../../renderer/components/resource-map";
export * from "../../renderer/components/resource-metrics";
export * from "../../renderer/components/select";
export * from "../../renderer/components/slider";
export * from "../../renderer/components/status-brick";
export * from "../../renderer/components/stepper";
export * from "../../renderer/components/switch";
export * from "../../renderer/components/table";
export * from "../../renderer/components/tabs";
export * from "../../renderer/components/tree-view";
// Explicit rather than a star export: the contract is the component, its props
// and its ref, none of which names a type of the virtualizing library.
export {
  VirtualList,
  type VirtualListAlign,
  type VirtualListProps,
  type VirtualListRef,
} from "../../renderer/components/virtual-list";
export * from "../../renderer/components/with-tooltip";
export * from "../../renderer/components/wizard";
export * from "../../renderer/components/workloads-pods/pod-charts";
export * from "../../renderer/components/workloads-pods/pod-details-list";

export type {
  AdditionalCategoryColumnRegistration,
  CategoryColumnRegistration,
} from "../../renderer/components/catalog/custom-category-columns";

export const CommandOverlay = asLazyInjectedForExtensionApi(commandOverlayInjectable);

export type { ConfirmDialogBooleanParams, ConfirmDialogParams, ConfirmDialogProps };
export const ConfirmDialog = Object.assign(_ConfirmDialog, {
  open: asLazyInjectedFunctionForExtensionApi(openConfirmDialogInjectable),
  confirm: asLazyInjectedFunctionForExtensionApi(confirmInjectable),
});

export const Notifications = {
  ok: asLazyInjectedFunctionForExtensionApi(showSuccessNotificationInjectable),
  error: asLazyInjectedFunctionForExtensionApi(showErrorNotificationInjectable),
  checkedError: asLazyInjectedFunctionForExtensionApi(showCheckedErrorNotificationInjectable),
  info: asLazyInjectedFunctionForExtensionApi(showInfoNotificationInjectable),
  shortInfo: asLazyInjectedFunctionForExtensionApi(showShortInfoNotificationInjectable),
};

export const createTerminalTab = asLazyInjectedFunctionForExtensionApi(createTerminalTabInjectable);

export const terminalStore = Object.assign(asLazyInjectedForExtensionApi(terminalStoreInjectable), {
  sendCommand: asLazyInjectedFunctionForExtensionApi(sendCommandInjectable),
});

const renameTab = asLazyInjectedFunctionForExtensionApi(renameTabInjectable);
const podStore = asLazyInjectedForExtensionApi(podStoreInjectable);

export const logTabStore = Object.assign(asLazyInjectedForExtensionApi(logTabStoreInjectable), {
  createPodTab: asLazyInjectedFunctionForExtensionApi(createPodLogsTabInjectable),
  createWorkloadTab: asLazyInjectedFunctionForExtensionApi(createWorkloadLogsTabInjectable),
  renameTab: (tabId: string): void => {
    const { selectedPodId } = logTabStore.getData(tabId) ?? {};
    const pod = selectedPodId && podStore.getById(selectedPodId);

    if (pod) {
      renameTab(tabId, `Pod ${pod.getName()}`);
    }
  },
  tabs: undefined,
});

export class TerminalStore {
  static getInstance() {
    return terminalStore;
  }

  static createInstance() {
    return terminalStore;
  }

  static resetInstance() {
    console.warn("TerminalStore.resetInstance() does nothing");
  }
}

export const notificationsStore = asLazyInjectedForExtensionApi(notificationsStoreInjectable);
