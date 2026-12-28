/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { disposer } from "@freelensapp/utilities";
import autoBind from "auto-bind";
import { action, observable, reaction } from "mobx";
import { ItemStore } from "../../../common/item.store";
import { PortForwardItem } from "../port-forward-item";

import type { JsonApi } from "@freelensapp/json-api";
import type { Logger } from "@freelensapp/logger";

import type { StorageLayer } from "../../utils/storage-helper";
import type { ForwardedPort } from "../port-forward-item";
import type { RequestActivePortForward } from "./request-active-port-forward.injectable";

interface Dependencies {
  readonly storage: StorageLayer<ForwardedPort[] | undefined>;
  readonly apiBase: JsonApi; // TODO: replace with individual dependencies
  readonly logger: Logger;
  notifyErrorPortForwarding: (message: string, id?: string) => void;
  requestActivePortForward: RequestActivePortForward;
}

type PortForwardId = Pick<ForwardedPort, "kind" | "namespace" | "name" | "port">;

export class PortForwardStore extends ItemStore<PortForwardItem> {
  @observable accessor portForwards: PortForwardItem[] = [];

  constructor(protected readonly dependencies: Dependencies) {
    super();
    autoBind(this);

    this.init();
  }

  private async init() {
    const savedPortForwards = this.dependencies.storage.get(); // undefined on first load

    if (Array.isArray(savedPortForwards) && savedPortForwards.length > 0) {
      this.dependencies.logger.info("[PORT-FORWARD-STORE] starting saved port-forwards");

      const isStopped = (pf: ForwardedPort) => pf.status === "Disabled" && !pf.hasEnded;

      // add the ones that the user stopped
      await Promise.all(savedPortForwards.filter(isStopped).map(this.add));

      // start the active ones (assume active if the status is undefined, for backward compatibility) and the ones that ended by themselves,
      // and check if they started successfully
      const results = await Promise.allSettled(
        savedPortForwards.filter((pf) => !isStopped(pf)).map((pf) => this.add({ ...pf, status: "Active" })),
      );

      for (const result of results) {
        if (result.status === "rejected" || result.value.status === "Disabled") {
          this.dependencies.notifyErrorPortForwarding("One or more port-forwards could not be started");

          return;
        }
      }
    }
  }

  watch() {
    return disposer(
      reaction(
        () => this.portForwards.slice(),
        () => this.loadAll(),
      ),
    );
  }

  loadAll() {
    return this.loadItems(() => {
      const portForwards = this.getPortForwards();

      this.dependencies.storage.set(portForwards);

      this.portForwards = [];
      portForwards.map((pf) => this.portForwards.push(new PortForwardItem(pf)));

      return this.portForwards;
    });
  }

  async removeItems(items: PortForwardItem[]) {
    await Promise.all(items.map(this.remove));
  }

  getById(id: string) {
    const index = this.getIndexById(id);

    if (index === -1) {
      return undefined;
    }

    return this.getItems()[index];
  }

  /**
   * add a port-forward to the store and optionally start it
   * @param portForward the port-forward to add. If the port-forward already exists in the store it will be
   * returned with its current state. If the forwardPort field is 0 then an arbitrary port will be
   * used. If the status field is "Active" or not present then an attempt is made to start the port-forward.
   *
   * @returns the port-forward with updated status ("Active" if successfully started, "Disabled" otherwise) and
   * forwardPort
   */
  add = action(async (portForward: ForwardedPort): Promise<ForwardedPort> => {
    const pf = this.findPortForward(portForward);

    if (pf) {
      return pf;
    }

    this.portForwards.push(new PortForwardItem(portForward));

    if (!portForward.status) {
      portForward.status = "Active";
    }

    if (portForward.status === "Active") {
      portForward = await this.start(portForward);
    }

    return portForward;
  });

  /**
   * modifies a port-forward in the store, including the forwardPort and protocol
   * @param portForward the port-forward to modify.
   *
   * @returns the port-forward after being modified.
   */
  modify = action(async (portForward: ForwardedPort, desiredPort: number): Promise<ForwardedPort> => {
    const pf = this.findPortForward(portForward);

    if (!pf) {
      throw new Error("port-forward not found");
    }

    if (pf.status === "Active") {
      try {
        await this.stop(pf);
      } catch {
        // ignore, assume it is stopped and proceed to restart it
      }

      pf.forwardPort = desiredPort;
      pf.protocol = portForward.protocol ?? "http";
      this.setPortForward(pf);

      return await this.start(pf);
    }

    pf.forwardPort = desiredPort;
    this.setPortForward(pf);

    return pf as ForwardedPort;
  });

  /**
   * remove and stop an existing port-forward.
   * @param portForward the port-forward to remove.
   */
  remove = action(async (portForward: ForwardedPort) => {
    const pf = this.findPortForward(portForward);

    if (!pf) {
      const error = new Error("port-forward not found");

      this.dependencies.logger.warn(`[PORT-FORWARD-STORE] Error getting port-forward: ${error}`, portForward);

      return;
    }

    try {
      await this.stop(portForward);
    } catch (error) {
      if (pf.status === "Active") {
        this.dependencies.logger.warn(`[PORT-FORWARD-STORE] Error removing port-forward: ${error}`, portForward);
      }
    }

    const index = this.portForwards.findIndex(portForwardsEqual(portForward));

    if (index >= 0) {
      this.portForwards.splice(index, 1);
    }
  });

  /**
   * gets the list of port-forwards in the store
   *
   * @returns the port-forwards
   */
  getPortForwards = (): ForwardedPort[] => {
    return this.portForwards;
  };

  /**
   * stop an existing port-forward. Its status is set to "Disabled" after successfully stopped. Main answers
   * the request once the local port is free.
   * @param portForward the port-forward to stop.
   *
   * @throws if the port-forward could not be stopped. Its status is unchanged
   */
  stop = action(async (portForward: ForwardedPort) => {
    const pf = this.findPortForward(portForward);

    if (!pf) {
      this.dependencies.logger.warn(
        "[PORT-FORWARD-STORE] Error getting port-forward: port-forward not found",
        portForward,
      );

      return;
    }

    const { port, forwardPort } = portForward;

    try {
      await this.dependencies.apiBase.del(
        `/pods/port-forward/${portForward.namespace}/${portForward.kind}/${portForward.name}`,
        { query: { port, forwardPort } },
      );
    } catch (error) {
      this.dependencies.logger.warn(`[PORT-FORWARD-STORE] Error stopping active port-forward: ${error}`, portForward);
      throw error;
    }

    pf.status = "Disabled";
    pf.hasEnded = false;

    this.setPortForward(pf);
  });

  /**
   * shows a port-forward that ended by itself as "Disabled", and tells the user
   * @param portForward the port-forward that main reports as ended.
   */
  setEnded = action((portForward: PortForwardId) => {
    const pf = this.findPortForward(portForward);

    if (pf?.status !== "Active") {
      return;
    }

    pf.status = "Disabled";
    pf.hasEnded = true;
    this.setPortForward(pf);

    const ended = this.portForwards.filter(({ hasEnded }) => hasEnded);

    // A lost connection to the cluster ends all of them at once: with the same id, one notification takes the place
    // of the one before
    this.dependencies.notifyErrorPortForwarding(
      ended.length > 1
        ? `The port-forwards from the local ports ${ended.map(({ forwardPort }) => forwardPort).join(", ")} have ended`
        : `The port-forward from the local port ${pf.forwardPort} to the ${pf.kind} ${pf.name} has ended`,
      "port-forward-ended",
    );
  });

  private findPortForward = (portForward: PortForwardId) => {
    return this.portForwards.find(portForwardsEqual(portForward));
  };

  private setPortForward = action((portForward: ForwardedPort) => {
    const index = this.portForwards.findIndex(portForwardsEqual(portForward));

    if (index < 0) {
      return;
    }

    this.portForwards[index] = new PortForwardItem(portForward);
  });

  /**
   * start an existing port-forward
   * @param portForward the port-forward to start. If the forwardPort field is 0 then an arbitrary port will be
   * used
   *
   * @returns the port-forward with updated status ("Active" if successfully started, "Disabled" otherwise) and
   * forwardPort
   *
   * @throws if the port-forward does not already exist in the store
   */
  start = action(async (portForward: ForwardedPort): Promise<ForwardedPort> => {
    const pf = this.findPortForward(portForward);

    if (!pf) {
      throw new Error("cannot start non-existent port-forward");
    }

    const { port, forwardPort, address } = pf;
    let response: { port: number };

    pf.hasEnded = false;

    try {
      response = await this.dependencies.apiBase.post(`/pods/port-forward/${pf.namespace}/${pf.kind}/${pf.name}`, {
        query: { port, forwardPort, address },
      });

      // expecting the received port to be the specified port, unless the specified port is 0, which indicates any available port is suitable
      if (pf.forwardPort && response?.port && response.port != +pf.forwardPort) {
        this.dependencies.logger.warn(`[PORT-FORWARD-STORE] specified ${pf.forwardPort}, got ${response.port}`);
      }

      pf.forwardPort = response.port;
      pf.status = "Active";
    } catch (error) {
      this.dependencies.logger.warn(`[PORT-FORWARD-STORE] Error starting port-forward: ${error}`, pf);
      pf.status = "Disabled";
    }

    this.setPortForward(pf);

    return pf as ForwardedPort;
  });

  /**
   * get a port-forward from the store, with up-to-date status
   * @param portForward the port-forward to get.
   *
   * @returns the port-forward with updated status ("Active" if running, "Disabled" if not) and
   * forwardPort used.
   *
   * @throws if the port-forward does not exist in the store
   */
  getPortForward = async (portForward: ForwardedPort): Promise<ForwardedPort | undefined> => {
    if (!this.findPortForward(portForward)) {
      throw new Error("port-forward not found");
    }

    try {
      // check if the port-forward is active, and if so check if it has the same local port
      const pf = await this.dependencies.requestActivePortForward(portForward);

      if (pf?.forwardPort && pf.forwardPort !== portForward.forwardPort) {
        this.dependencies.logger.warn(
          `[PORT-FORWARD-STORE] local port, expected ${pf.forwardPort}, got ${portForward.forwardPort}`,
        );
      }

      return pf;
    } catch (error) {
      // port is not active
      return undefined;
    }
  };
}

function portForwardsEqual(portForward: PortForwardId) {
  return (pf: ForwardedPort) =>
    pf.kind == portForward.kind &&
    pf.name == portForward.name &&
    pf.namespace == portForward.namespace &&
    pf.port == portForward.port;
}
