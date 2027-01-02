/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { loggerInjectionToken } from "@freelensapp/logger";
import { withInjectables } from "@ogre-tools/injectable-react";
import React from "react";

import type { KubeObject } from "@freelensapp/kube-object";
import type { Logger } from "@freelensapp/logger";

import type { ComponentType, ErrorInfo } from "react";

export interface KubeObjectListColumnOfExtensionProps<K extends KubeObject = KubeObject> {
  object: K;
  extensionName: string;
  columnId: string;
  Render: ComponentType<{ object: K }>;
}

interface Dependencies {
  logger: Logger;
}

interface State {
  failed: boolean;
}

/**
 * A list column rendered by an extension, inside a boundary of its own. A
 * component that throws costs only its cell.
 */
class NonInjectedKubeObjectListColumnOfExtension<K extends KubeObject> extends React.Component<
  KubeObjectListColumnOfExtensionProps<K> & Dependencies,
  State
> {
  public state: State = { failed: false };

  static getDerivedStateFromError(): State {
    return { failed: true };
  }

  componentDidUpdate(prevProps: KubeObjectListColumnOfExtensionProps<K> & Dependencies) {
    const { object } = this.props;

    if (
      this.state.failed &&
      (prevProps.object.getId() !== object.getId() ||
        prevProps.object.getResourceVersion() !== object.getResourceVersion())
    ) {
      this.setState({ failed: false });
    }
  }

  componentDidCatch(error: Error, errorInfo: ErrorInfo) {
    const { logger, extensionName, object, columnId } = this.props;

    logger.error(
      `[EXTENSIONS]: ${extensionName}: the column "${columnId}" of ${object.kind} failed to render`,
      error,
      `Component stack:${errorInfo.componentStack ?? " unknown"}`,
    );
  }

  render() {
    const { object, Render } = this.props;

    if (this.state.failed) {
      return null;
    }

    return <Render object={object} />;
  }
}

export const KubeObjectListColumnOfExtension = withInjectables<
  Dependencies,
  KubeObjectListColumnOfExtensionProps
>(NonInjectedKubeObjectListColumnOfExtension, {
  getProps: (di, props) => ({
    ...props,
    logger: di.inject(loggerInjectionToken),
  }),
});
