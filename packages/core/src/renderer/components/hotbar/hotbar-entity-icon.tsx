/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */
/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Icon } from "@freelensapp/icon";
import { cssNames } from "@freelensapp/utilities";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observable } from "mobx";
import { observer } from "mobx-react";
import React from "react";
import catalogCategoryRegistryInjectable from "../../../common/catalog/category-registry.injectable";
import visitEntityContextMenuInjectable from "../../../common/catalog/visit-entity-context-menu.injectable";
import { LensKubernetesClusterStatus } from "../../../common/catalog-entities/kubernetes-cluster";
import activeEntityInjectable from "../../api/catalog/entity/active.injectable";
import navigateInjectable from "../../navigation/navigate.injectable";
import splitClusterIdsInjectable from "../cluster-manager/split-view/split-cluster-ids.injectable";
import toggleSplitClusterInjectable from "../cluster-manager/split-view/toggle-split-cluster.injectable";
import styles from "./hotbar-entity-icon.module.scss";
import { HotbarIcon } from "./hotbar-icon";

import type { IClassName } from "@freelensapp/utilities";

import type { IComputedValue } from "mobx";

import type { CatalogCategoryRegistry, CatalogEntity, CatalogEntityContextMenu } from "../../../common/catalog";
import type { VisitEntityContextMenu } from "../../../common/catalog/visit-entity-context-menu.injectable";
import type { Navigate } from "../../navigation/navigate.injectable";
import type { ToggleSplitCluster } from "../cluster-manager/split-view/toggle-split-cluster.injectable";

export interface HotbarEntityIconProps {
  entity: CatalogEntity;
  index: number;
  errorClass?: IClassName;
  add: (item: CatalogEntity, index: number) => void;
  remove: (uid: string) => void;
  size?: number;
  onClick?: () => void;
  className?: string;
}

interface Dependencies {
  visitEntityContextMenu: VisitEntityContextMenu;
  catalogCategoryRegistry: CatalogCategoryRegistry;
  activeEntity: IComputedValue<CatalogEntity | undefined>;
  navigate: Navigate;
  splitClusterIds: readonly string[];
  toggleSplitCluster: ToggleSplitCluster;
}

@observer
class NonInjectedHotbarEntityIcon extends React.Component<HotbarEntityIconProps & Dependencies> {
  private readonly menuItems = observable.array<CatalogEntityContextMenu>();

  private renderKindIcon() {
    const className = styles.badge;
    const category = this.props.catalogCategoryRegistry.getCategoryForEntity(this.props.entity);

    if (!category) {
      return <Icon material="bug_report" className={className} />;
    }

    if (Icon.isSvg(category.metadata.icon)) {
      return <Icon svg={category.metadata.icon} className={className} />;
    }

    return <Icon material={category.metadata.icon} className={className} />;
  }

  private renderLedIcon() {
    if (this.props.entity.kind !== "KubernetesCluster") {
      return null;
    }

    return (
      <div
        className={cssNames(styles.led, {
          // TODO: make it more generic
          [styles.online]: this.props.entity.status.phase === LensKubernetesClusterStatus.CONNECTED,
        })}
      />
    );
  }

  isActive(item: CatalogEntity) {
    return this.props.activeEntity.get()?.metadata?.uid == item.getId();
  }

  onMenuOpen() {
    this.menuItems.replace([
      {
        title: "Remove from Hotbar",
        onClick: () => this.props.remove(this.props.entity.getId()),
      },
    ]);

    if (this.props.entity.kind === "KubernetesCluster") {
      const clusterId = this.props.entity.getId();

      this.menuItems.push({
        title: this.props.splitClusterIds.includes(clusterId) ? "Remove from Split View" : "Add to Split View",
        onClick: () => this.props.toggleSplitCluster(clusterId),
      });
    }

    this.props.visitEntityContextMenu(this.props.entity, {
      menuItems: this.menuItems,
      navigate: this.props.navigate,
    });
  }

  render() {
    const { entity, className, onClick } = this.props;

    return (
      <HotbarIcon
        uid={entity.getId()}
        title={entity.getName()}
        shortName={entity.metadata.shortName}
        source={entity.metadata.source}
        src={entity.spec.icon?.src}
        material={entity.spec.icon?.material}
        background={entity.spec.icon?.background}
        className={className}
        active={this.isActive(entity)}
        onMenuOpen={() => this.onMenuOpen()}
        disabled={!entity}
        menuItems={this.menuItems}
        tooltip={entity.metadata.source ? `${entity.getName()} (${entity.metadata.source})` : entity.getName()}
        onClick={onClick}
      >
        {this.renderLedIcon()}
        {this.renderKindIcon()}
      </HotbarIcon>
    );
  }
}

export const HotbarEntityIcon = withInjectables<Dependencies, HotbarEntityIconProps>(NonInjectedHotbarEntityIcon, {
  getProps: (di, props) => ({
    ...props,
    catalogCategoryRegistry: di.inject(catalogCategoryRegistryInjectable),
    visitEntityContextMenu: di.inject(visitEntityContextMenuInjectable),
    activeEntity: di.inject(activeEntityInjectable),
    navigate: di.inject(navigateInjectable),
    splitClusterIds: di.inject(splitClusterIdsInjectable),
    toggleSplitCluster: di.inject(toggleSplitClusterInjectable),
  }),
});
