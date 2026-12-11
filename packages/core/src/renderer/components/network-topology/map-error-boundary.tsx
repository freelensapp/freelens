/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import React from "react";

import type { ReactNode } from "react";

export interface MapErrorBoundaryProps {
  children?: ReactNode;
  /** Rendered instead of the map when it throws, e.g. the legacy list. */
  fallback: ReactNode;
  /** Clears a caught error when it changes, e.g. on a mode flip. */
  resetKey?: string;
}

interface State {
  error?: Error;
  resetKey?: string;
}

/**
 * A map fault must never block the legacy view, so this boundary falls
 * back to it with a visible note instead of an application crash page.
 */
export class MapErrorBoundary extends React.Component<MapErrorBoundaryProps, State> {
  public state: State = {};

  static getDerivedStateFromProps(props: MapErrorBoundaryProps, state: State): Partial<State> | null {
    if (props.resetKey !== state.resetKey) {
      return { error: undefined, resetKey: props.resetKey };
    }

    return null;
  }

  static getDerivedStateFromError(error: Error): Partial<State> {
    return { error };
  }

  componentDidCatch(error: Error) {
    this.setState({ error });
  }

  render() {
    if (this.state.error) {
      return (
        <>
          <p role="alert" data-testid="network-map-error">
            {`The map could not be drawn (${this.state.error.message}). Showing the list instead.`}
          </p>
          {this.props.fallback}
        </>
      );
    }

    return this.props.children;
  }
}
