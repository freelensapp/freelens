/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { showErrorNotificationInjectable } from "@freelensapp/notifications";
import { withInjectables } from "@ogre-tools/injectable-react";
import { observer } from "mobx-react";
import { useEffect, useRef, useState } from "react";
import { computeDefaultShortName, limitGraphemeLengthOf } from "../../../common/catalog/helpers";
import { accentColorOptions } from "../../themes/accent-colors";
import activeThemeInjectable from "../../themes/active.injectable";
import { iconColors } from "../avatar/icon-colors";
import { ColorSwatch, ColorSwatchGroup, CustomColorSwatch } from "../color-swatch/color-swatch";
import { Input } from "../input";
import { SubTitle } from "../layout/sub-title";
import { readIconFile } from "./read-icon-file";

import type { ShowNotification } from "@freelensapp/notifications";
import type { ReadonlyDeep } from "@freelensapp/type-fest";

import type { IComputedValue } from "mobx";
import type { ChangeEvent } from "react";

import type { KubernetesCluster } from "../../../common/catalog-entities";
import type { Cluster } from "../../../common/cluster/cluster";
import type { LensTheme } from "../../themes/lens-theme";

export const maxIconShortNameLength = 3;

export interface ClusterIconAppearanceSettingProps {
  cluster: Cluster;
  entity: KubernetesCluster;
}

export const ClusterIconLabelSetting = observer(({ cluster, entity }: ClusterIconAppearanceSettingProps) => {
  const savedShortName = cluster.preferences.iconShortName ?? "";
  const [shortName, setShortName] = useState(savedShortName);

  // The field keeps what is typed until blur, but follows a label saved elsewhere.
  useEffect(() => setShortName(savedShortName), [savedShortName]);

  const saveShortName = () => {
    const value = shortName.trim();

    if (value) {
      cluster.preferences.iconShortName = value;
    } else if (cluster.preferences.iconShortName) {
      cluster.preferences.iconShortName = null;
    }
  };

  return (
    <>
      <SubTitle title="Label" />
      <Input
        theme="round-black"
        value={shortName}
        size={maxIconShortNameLength}
        placeholder={computeDefaultShortName(entity.getName()).toUpperCase()}
        onChange={(value) => setShortName(limitGraphemeLengthOf(value, maxIconShortNameLength))}
        onBlur={saveShortName}
        onSubmit={saveShortName}
        data-testid="cluster-icon-short-name-input"
      />
    </>
  );
});

interface Dependencies {
  showErrorNotification: ShowNotification;
}

const NonInjectedClusterIconColorSetting = observer(
  ({ cluster, showErrorNotification }: ClusterIconAppearanceSettingProps & Dependencies) => {
    const fileInput = useRef<HTMLInputElement>(null);
    const currentIcon = cluster.preferences.icon;
    const hasImage = Boolean(currentIcon?.startsWith("data:"));
    const customColor =
      currentIcon && !hasImage && !iconColors.some((color) => color.value === currentIcon) ? currentIcon : undefined;

    const pickColor = (color: string | null) => {
      cluster.preferences.icon = color;
    };

    const pickImage = async (event: ChangeEvent<HTMLInputElement>) => {
      const [file] = event.target.files ?? [];

      // The same file picked again has to fire the change event again.
      event.target.value = "";

      if (!file) {
        return;
      }

      try {
        cluster.preferences.icon = await readIconFile(file);
      } catch (error) {
        showErrorNotification(String(error));
      }
    };

    return (
      <>
        <SubTitle title="Icon Color" />
        <ColorSwatchGroup label="Icon color">
          <ColorSwatch
            tooltip="Pick a color automatically from the name of the cluster"
            selected={!currentIcon}
            onClick={() => currentIcon && pickColor(null)}
            data-testid="cluster-icon-color-default"
          >
            Auto
          </ColorSwatch>
          {iconColors.map((color) => (
            <ColorSwatch
              key={color.value}
              color={color.value}
              tooltip={color.name}
              aria-label={color.name}
              selected={!hasImage && currentIcon === color.value}
              onClick={() => pickColor(color.value)}
              data-testid={`cluster-icon-color-${color.name.toLowerCase()}`}
            />
          ))}
          <CustomColorSwatch value={customColor} onChange={pickColor} data-testid="cluster-icon-color-custom" />
          <ColorSwatch
            tooltip="Use an image instead of a solid color"
            selected={hasImage}
            onClick={() => fileInput.current?.click()}
            data-testid="cluster-icon-image"
          >
            Icon
          </ColorSwatch>
          <input
            ref={fileInput}
            type="file"
            accept="image/*"
            hidden
            onChange={pickImage}
            data-testid="cluster-icon-image-input"
          />
        </ColorSwatchGroup>
      </>
    );
  },
);

export const ClusterIconColorSetting = withInjectables<Dependencies, ClusterIconAppearanceSettingProps>(
  NonInjectedClusterIconColorSetting,
  {
    getProps: (di, props) => ({
      ...props,
      showErrorNotification: di.inject(showErrorNotificationInjectable),
    }),
  },
);

interface AccentColorDependencies {
  activeTheme: IComputedValue<ReadonlyDeep<LensTheme>>;
}

const NonInjectedClusterAccentColorSetting = observer(
  ({ cluster, activeTheme }: ClusterIconAppearanceSettingProps & AccentColorDependencies) => {
    const chosen = cluster.preferences.accentColor || undefined;
    const isCustom = chosen !== undefined && !accentColorOptions.some((option) => option.value === chosen);

    const pickColor = (color: string | undefined) => {
      cluster.preferences.accentColor = color;
    };

    return (
      <>
        <SubTitle title="Accent Color" />
        <ColorSwatchGroup label="Accent color">
          <ColorSwatch
            tooltip="Keep the accent color of the preferences"
            selected={chosen === undefined}
            onClick={() => chosen !== undefined && pickColor(undefined)}
            data-testid="cluster-accent-color-default"
          >
            Default
          </ColorSwatch>
          {accentColorOptions.map((option) => (
            <ColorSwatch
              key={option.value}
              color={option.value}
              tooltip={option.label}
              aria-label={option.label}
              selected={chosen === option.value}
              onClick={() => pickColor(option.value)}
              data-testid={`cluster-accent-color-${option.label.toLowerCase()}`}
            />
          ))}
          <CustomColorSwatch
            value={isCustom ? chosen : undefined}
            initialColor={chosen ?? activeTheme.get().colors.primary}
            onChange={pickColor}
            data-testid="cluster-accent-color-custom"
          />
        </ColorSwatchGroup>
      </>
    );
  },
);

/**
 * The accent color of the cluster, which overrides the accent color of the preferences, in both
 * theme types, while the cluster is shown.
 */
export const ClusterAccentColorSetting = withInjectables<AccentColorDependencies, ClusterIconAppearanceSettingProps>(
  NonInjectedClusterAccentColorSetting,
  {
    getProps: (di, props) => ({
      ...props,
      activeTheme: di.inject(activeThemeInjectable),
    }),
  },
);
