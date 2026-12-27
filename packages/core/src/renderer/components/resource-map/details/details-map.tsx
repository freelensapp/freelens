/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { useEffect, useRef, useState } from "react";
import { DrawerTitle } from "../../drawer";
import { ResourceMap } from "../resource-map";
import { detailsMapKindsOf } from "./details-map-kinds";

import type { KubeObject } from "@freelensapp/kube-object";

import type { KubeObjectDetailsProps } from "../../kube-object-details";

const DetailsMapOf = ({ object }: { object: KubeObject }) => {
  const ref = useRef<HTMLDivElement>(null);
  const [isSeen, setSeen] = useState(false);

  // The map lists several kinds of the namespace, which most readers of the details never scroll down to.
  useEffect(() => {
    if (!ref.current || typeof IntersectionObserver === "undefined") return;

    const observer = new IntersectionObserver(([entry]) => {
      if (!entry.isIntersecting) return;

      setSeen(true);
      observer.disconnect();
    });

    observer.observe(ref.current);

    return () => observer.disconnect();
  }, []);

  return (
    <div ref={ref}>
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

/** The map of what an object is connected with, in its details. */
export const DetailsMap = ({ object }: KubeObjectDetailsProps) => <DetailsMapOf key={object.getId()} object={object} />;
