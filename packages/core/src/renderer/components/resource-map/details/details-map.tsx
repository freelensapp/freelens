/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useEffect, useRef, useState } from "react";
import { DrawerTitle } from "../../drawer";
import { ResourceMap } from "../resource-map";
import { detailsMapKindsOf } from "./details-map-kinds";

import type { KubeObjectDetailsProps } from "../../kube-object-details";

/** The map of what an object is connected with, in its details. */
export const DetailsMap = ({ object }: KubeObjectDetailsProps) => {
  const ref = useRef<HTMLDivElement>(null);
  const [isSeen, setSeen] = useState(false);

  // The map lists several kinds of the namespace, which most readers of the details never scroll down to.
  useEffect(() => {
    if (!ref.current) return;

    const observer = new IntersectionObserver((entries) => {
      if (!entries.some(({ isIntersecting }) => isIntersecting)) return;

      setSeen(true);
      observer.disconnect();
    });

    observer.observe(ref.current);

    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref} data-testid="details-map-section">
      <DrawerTitle>Resource Map</DrawerTitle>
      {isSeen && (
        <ResourceMap
          kinds={detailsMapKindsOf(object)}
          objects={[object]}
          current={object}
          expand="related"
          onObjectClick="details"
          data-testid="details-map"
        />
      )}
    </div>
  );
};
