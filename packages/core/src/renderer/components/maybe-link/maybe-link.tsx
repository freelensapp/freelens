/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Link } from "@freelensapp/routing";
import React from "react";

type MaybeLinkProps = Omit<React.ComponentProps<typeof Link>, "to"> & {
  to?: React.ComponentProps<typeof Link>["to"];
};

export function MaybeLink(props: MaybeLinkProps): React.ReactElement {
  const { children, to, ...rest } = props;
  if (to) {
    return (
      <Link to={to} {...rest}>
        {children}
      </Link>
    );
  } else {
    return <>{children}</>;
  }
}
