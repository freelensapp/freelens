/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./port-forwards.scss";

import { showErrorNotificationInjectable } from "@freelensapp/notifications";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observableRef } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import navigateToPortForwardsInjectable from "../../../common/front-end-routing/routes/cluster/network/port-forwards/navigate-to-port-forwards.injectable";
import portForwardStoreInjectable from "../../port-forward/port-forward-store/port-forward-store.injectable";
import { ItemListLayout } from "../item-object-list/list-layout";
import { SiblingsInTabLayout } from "../layout/siblings-in-tab-layout";
import { NamespaceSelectBadge } from "../namespaces/namespace-select-badge";
import { WithTooltip } from "../with-tooltip";
import { PortForwardDetails } from "./port-forward-details";
import { PortForwardMenu } from "./port-forward-menu";
import portForwardsRouteParametersInjectable from "./port-forwards-route-parameters.injectable";

import type { ShowNotification } from "@freelensapp/notifications";
import type { IComputedValue } from "mobx";

import type { NavigateToPortForwards } from "../../../common/front-end-routing/routes/cluster/network/port-forwards/navigate-to-port-forwards.injectable";
import type { PortForwardItem, PortForwardStore } from "../../port-forward";

enum columnId {
  name = "name",
  namespace = "namespace",
  kind = "kind",
  port = "port",
  forwardPort = "forwardPort",
  protocol = "protocol",
  status = "status",
  address = "address",
}

interface Dependencies {
  portForwardStore: PortForwardStore;
  forwardport: IComputedValue<string>;
  navigateToPortForwards: NavigateToPortForwards;
  showErrorNotification: ShowNotification;
}

@observer
class NonInjectedPortForwards extends React.Component<Dependencies> {
  private readonly disposers: (() => void)[] = [];

  // mobx-react 9 forbids reading this.props inside a derivation. getItems is invoked
  // from ItemListLayout's render (a derivation other than this component's own render),
  // so it reads props from this observable snapshot, refreshed on every update, instead
  // of this.props.
  @observableRef private accessor observableProps: Readonly<Dependencies>;

  constructor(props: Dependencies) {
    super(props);
    this.observableProps = props;
  }

  componentDidMount() {
    this.disposers.push(this.props.portForwardStore.watch());
  }

  componentWillUnmount() {
    this.disposers.forEach((dispose) => dispose());
  }

  componentDidUpdate() {
    this.observableProps = this.props;
  }

  // Plain getter (not @computed): reads this.props, which mobx-react 9 forbids
  // inside a derivation. Read from render, reactivity is preserved by the
  // observer render reaction.
  get selectedPortForward() {
    const forwardport = this.props.forwardport.get();

    if (!forwardport) {
      return undefined;
    }

    return this.props.portForwardStore.getById(forwardport);
  }

  onDetails = (item: PortForwardItem) => {
    if (item === this.selectedPortForward) {
      this.hideDetails();
    } else {
      this.showDetails(item);
    }
  };

  showDetails = (item: PortForwardItem) => {
    this.props.navigateToPortForwards({
      forwardport: item.getId(),
    });
  };

  hideDetails = () => {
    this.props.navigateToPortForwards();
  };

  restartAll = async () => {
    const restarted = await this.props.portForwardStore.restartAll();
    const failed = restarted.filter((item) => item.status === "Disabled");

    if (failed.length > 0) {
      this.props.showErrorNotification(
        `Could not restart ${failed.length} port-forward${failed.length === 1 ? "" : "s"}. The others were restarted.`,
      );
    }
  };

  renderRemoveDialogMessage(selectedItems: PortForwardItem[]) {
    const forwardPorts = selectedItems.map((item) => item.getForwardPort()).join(", ");

    return (
      <div>
        <>
          {"Stop forwarding from "}
          <b>{forwardPorts}</b>?
        </>
      </div>
    );
  }

  render() {
    // One page serves every path of the route, so the path parameter keys the crash of its content: another path
    // renders it again.
    return (
      <SiblingsInTabLayout resetKey={this.props.forwardport.get()}>
        <ItemListLayout
          isConfigurable
          tableId="port_forwards"
          className="PortForwards"
          store={this.props.portForwardStore}
          getItems={() => this.observableProps.portForwardStore.items}
          sortingCallbacks={{
            [columnId.name]: (item) => item.getName(),
            [columnId.namespace]: (item) => item.getNs(),
            [columnId.kind]: (item) => item.getKind(),
            [columnId.port]: (item) => item.getPort(),
            [columnId.forwardPort]: (item) => item.getForwardPort(),
            [columnId.protocol]: (item) => item.getProtocol(),
            [columnId.status]: (item) => item.getStatus(),
          }}
          searchFilters={[(item) => item.getSearchFields()]}
          renderHeaderTitle="Port Forwarding"
          customizeHeader={({ info, ...headerPlaceholders }) => ({
            ...headerPlaceholders,
            info: (
              <>
                {info}
                <button type="button" className="restart-all" onClick={this.restartAll}>
                  Restart all
                </button>
              </>
            ),
          })}
          renderTableHeader={[
            { title: "Name", className: "name", sortBy: columnId.name, id: columnId.name },
            { title: "Namespace", className: "namespace", sortBy: columnId.namespace, id: columnId.namespace },
            { title: "Kind", className: "kind", sortBy: columnId.kind, id: columnId.kind },
            { title: "Pod Port", className: "port", sortBy: columnId.port, id: columnId.port },
            { title: "Local Port", className: "forwardPort", sortBy: columnId.forwardPort, id: columnId.forwardPort },
            { title: "Protocol", className: "protocol", sortBy: columnId.protocol, id: columnId.protocol },
            { title: "Address", className: "address", sortBy: columnId.address, id: columnId.address },
            { title: "Status", className: "status", sortBy: columnId.status, id: columnId.status },
          ]}
          renderTableContents={(item) => [
            <WithTooltip>{item.getName()}</WithTooltip>,
            <NamespaceSelectBadge key="namespace" namespace={item.getNs()} />,
            <WithTooltip>{item.getKind()}</WithTooltip>,
            <WithTooltip>{item.getPort()}</WithTooltip>,
            <WithTooltip>{item.getForwardPort()}</WithTooltip>,
            <WithTooltip>{item.getProtocol()}</WithTooltip>,
            <WithTooltip>{item.getAddress()}</WithTooltip>,
            { title: <WithTooltip>{item.getStatus()}</WithTooltip>, className: item.getStatus().toLowerCase() },
          ]}
          renderItemMenu={(pf) => (
            <PortForwardMenu portForward={pf} removeConfirmationMessage={this.renderRemoveDialogMessage([pf])} />
          )}
          customizeRemoveDialog={(selectedItems) => ({
            message: this.renderRemoveDialogMessage(selectedItems),
          })}
          detailsItem={this.selectedPortForward}
          onDetails={this.onDetails}
        />
        {this.selectedPortForward && (
          <PortForwardDetails portForward={this.selectedPortForward} hideDetails={this.hideDetails} />
        )}
      </SiblingsInTabLayout>
    );
  }
}

export const PortForwards = withInjectables<Dependencies>(NonInjectedPortForwards, {
  getProps: (di) => ({
    portForwardStore: di.inject(portForwardStoreInjectable),
    ...di.inject(portForwardsRouteParametersInjectable),
    navigateToPortForwards: di.inject(navigateToPortForwardsInjectable),
    showErrorNotification: di.inject(showErrorNotificationInjectable),
  }),
});
