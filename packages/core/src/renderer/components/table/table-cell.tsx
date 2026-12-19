/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import "./table-cell.scss";

import { Icon } from "@freelensapp/icon";
import { cssNames } from "@freelensapp/utilities";
import autoBindReact from "auto-bind/react";
import React from "react";
import { Checkbox } from "../checkbox";
import { WithTooltip } from "../with-tooltip";
import { TableHeadContext } from "./table-head-context";

import type { TableCellProps } from "@freelensapp/list-layout";

export type TableCellElem = React.ReactElement<TableCellProps>;

/**
 * The text of a title made of plain text only, such as `"Last Seen"`, or
 * `undefined` for anything else: an icon, a checkbox or a custom element.
 */
function getTextTitle(content: React.ReactNode): string | undefined {
  const parts = React.Children.toArray(content);

  if (!parts.length || !parts.every((part) => typeof part === "string" || typeof part === "number")) {
    return undefined;
  }

  const text = parts.join("");

  return text.trim() ? text : undefined;
}

export class TableCell extends React.Component<TableCellProps> {
  static contextType = TableHeadContext;
  declare context: React.ContextType<typeof TableHeadContext>;

  private suppressClick = false;

  constructor(props: TableCellProps) {
    super(props);
    autoBindReact(this);
  }

  onClick(evt: React.MouseEvent<HTMLDivElement>) {
    const { _sort, sortBy, onClick } = this.props;

    if (this.suppressClick) {
      return;
    }

    onClick?.(evt);

    if (_sort && typeof sortBy === "string") {
      _sort(sortBy);
    }
  }

  private suppressClickUntilMouseUp() {
    this.suppressClick = true;

    const clear = () => {
      window.removeEventListener("mouseup", clear);
      // Defer clearing so the subsequent click event (fired after mouseup) is suppressed.
      requestAnimationFrame(() => {
        this.suppressClick = false;
      });
    };

    window.addEventListener("mouseup", clear);
  }

  renderSortIcon() {
    const { sortBy, _sorting } = this.props;

    if (!_sorting || !sortBy) {
      return null;
    }

    const sortActive = _sorting.sortBy === sortBy;
    const sortIconName = !sortActive || _sorting.orderBy === "desc" ? "arrow_drop_down" : "arrow_drop_up";

    return <Icon className={cssNames("sortIcon", { enabled: sortActive })} material={sortIconName} />;
  }

  renderCheckbox() {
    const { checkbox, isChecked } = this.props;
    const showCheckbox = isChecked !== undefined;

    if (checkbox && showCheckbox) {
      return <Checkbox value={isChecked} />;
    }

    return null;
  }

  /**
   * A text title of a column gets the full title in a tooltip, as the cells
   * of the lists do, so that a title cut by a narrow column can still be read.
   * The tooltip does not expand on a click, which sorts the column instead.
   */
  private renderContent(content: React.ReactNode) {
    if (!this.context) {
      return content;
    }

    const textTitle = getTextTitle(content);

    return (
      <TableHeadContext.Provider value={false}>
        {textTitle === undefined ? content : <WithTooltip expandable={false}>{textTitle}</WithTooltip>}
      </TableHeadContext.Provider>
    );
  }

  render() {
    const {
      className,
      checkbox,
      isChecked,
      scrollable,
      sortBy,
      _sort,
      _sorting,
      _nowrap,
      children,
      title,
      showWithColumn,
      resizable,
      onResizeStart,
      onResizeReset,
      style,
      ...cellProps
    } = this.props;

    const classNames = cssNames("TableCell", className, {
      checkbox,
      scrollable,
      nowrap: _nowrap,
      sorting: _sort && typeof sortBy === "string",
    });
    const content = this.renderContent(title || children);

    return (
      <div {...cellProps} className={classNames} style={style} onClick={this.onClick}>
        {this.renderCheckbox()}
        {_nowrap ? <div className="content">{content}</div> : content}
        {this.renderSortIcon()}
        {resizable ? (
          <div
            className="resize-handle"
            onMouseDown={(event) => {
              event.stopPropagation();
              this.suppressClickUntilMouseUp();
              onResizeStart?.(event.nativeEvent);
            }}
            onDoubleClick={(event) => {
              event.stopPropagation();
              onResizeReset?.();
            }}
          />
        ) : null}
      </div>
    );
  }
}
