/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import autoBind from "auto-bind";

import type { ItemObject } from "@freelensapp/list-layout";

export type ForwardedPortStatus = "Active" | "Disabled";
export interface ForwardedPort {
  kind: string;
  namespace: string;
  name: string;
  port: number;
  forwardPort: number;
  protocol?: string;
  status?: ForwardedPortStatus;
  address?: string;

  /**
   * It is "Disabled" because it ended by itself, not because the user stopped it: it starts again with the app, as
   * the active ones do.
   */
  hasEnded?: boolean;
}

export class PortForwardItem implements ItemObject {
  kind: string;
  namespace: string;
  name: string;
  port: number;
  forwardPort: number;
  protocol: string;
  status: ForwardedPortStatus;
  address: string;
  hasEnded: boolean;

  constructor(pf: ForwardedPort) {
    this.kind = pf.kind;
    this.namespace = pf.namespace;
    this.name = pf.name;
    this.port = pf.port;
    this.forwardPort = pf.forwardPort;
    this.protocol = pf.protocol ?? "http";
    this.status = pf.status ?? "Active";
    this.address = pf.address ?? "localhost";
    this.hasEnded = pf.hasEnded ?? false;

    autoBind(this);
  }

  getName() {
    return this.name;
  }

  getNs() {
    return this.namespace;
  }

  getId() {
    return `${this.namespace}-${this.kind}-${this.name}:${this.port}`;
  }

  getKind() {
    return this.kind;
  }

  getPort() {
    return this.port;
  }

  getForwardPort() {
    return this.forwardPort;
  }

  getProtocol() {
    return this.protocol;
  }

  getStatus() {
    return this.status;
  }

  getAddress() {
    return this.address;
  }

  getSearchFields() {
    return [this.name, this.namespace, this.kind, this.port, this.forwardPort, this.status];
  }
}
