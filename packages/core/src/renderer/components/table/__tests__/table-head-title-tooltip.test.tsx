/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { describe, expect, it } from "vitest";
import "@testing-library/jest-dom/vitest";
import { Icon } from "@freelensapp/icon";
import { fireEvent } from "@testing-library/react";
import { getDiForUnitTesting } from "../../../getDiForUnitTesting";
import { renderFor } from "../../test-utils/renderFor";
import { Table } from "../table";
import { TableCell } from "../table-cell";
import { TableHead } from "../table-head";
import { TableRow } from "../table-row";

interface Row {
  getId(): string;
  getName(): string;
  lastSeen: number;
}

const makeRow = (name: string, lastSeen: number): Row => ({
  getId: () => name,
  getName: () => name,
  lastSeen,
});

const rows = [makeRow("b", 2), makeRow("a", 1), makeRow("c", 3)];

const headCell = (container: HTMLElement, id: string) =>
  container.querySelector<HTMLElement>(`.TableHead .TableCell[id="${id}"]`)!;

/**
 * The text of the tooltip of a head cell, or `undefined` when it has none. The
 * unit tests replace `withTooltip` with a mock that renders the content of the
 * tooltip right after its target, the badge of `WithTooltip`.
 */
const tooltipOf = (cell: HTMLElement) => {
  const target = cell.querySelector<HTMLElement>(".badge");

  return target?.nextElementSibling?.textContent ?? undefined;
};

const lastSeenOrder = (container: HTMLElement) =>
  [...container.querySelectorAll(".TableRow")].map((row) => row.querySelector(".TableCell")?.textContent);

describe("the title of a table column", () => {
  describe("in a list, whose head cells get their title as a prop", () => {
    const renderList = () =>
      renderFor(getDiForUnitTesting())(
        <Table tableId="title-tooltip-list" sortable={{ lastSeen: (row: Row) => row.lastSeen }} sortSyncWithUrl={false}>
          <TableHead nowrap>
            <TableCell id="lastSeen" title="Last Seen" sortBy="lastSeen" />
            <TableCell id="icon" title={<Icon material="info" />} />
          </TableHead>
          {rows.map((row) => (
            <TableRow key={row.getId()} sortItem={row}>
              <TableCell>{row.getName()}</TableCell>
              <TableCell />
            </TableRow>
          ))}
        </Table>,
      );

    it("shows the full title in a tooltip", () => {
      const { container } = renderList();

      expect(tooltipOf(headCell(container, "lastSeen"))).toBe("Last Seen");
    });

    it("leaves a title that is not text without a tooltip", () => {
      const { container } = renderList();
      const cell = headCell(container, "icon");

      expect(cell.querySelector(".Icon")).toBeInTheDocument();
      expect(tooltipOf(cell)).toBeUndefined();
    });

    it("still sorts on a click on the title", () => {
      const { container } = renderList();
      const cell = headCell(container, "lastSeen");

      fireEvent.click(cell.querySelector(".badge")!);
      expect(lastSeenOrder(container)).toEqual(["a", "b", "c"]);

      fireEvent.click(cell);
      expect(lastSeenOrder(container)).toEqual(["c", "b", "a"]);
    });

    it("keeps the sort arrow next to the title", () => {
      const { container } = renderList();

      expect(headCell(container, "lastSeen").querySelector(".content + .sortIcon")).toBeInTheDocument();
    });
  });

  describe("in a table built by hand, whose head cells get their title as children", () => {
    const renderTable = () =>
      renderFor(getDiForUnitTesting())(
        <Table>
          <TableHead>
            <TableCell id="lastSeen">Last Seen</TableCell>
            <TableCell id="count">{42}</TableCell>
            <TableCell id="checkbox" checkbox isChecked={false} />
            <TableCell id="custom">
              <span className="custom">Custom</span>
            </TableCell>
          </TableHead>
          <TableRow>
            <TableCell id="value">Some value</TableCell>
          </TableRow>
        </Table>,
      );

    it("shows the full title in a tooltip", () => {
      const { container } = renderTable();

      expect(tooltipOf(headCell(container, "lastSeen"))).toBe("Last Seen");
    });

    it("shows a number as a title too", () => {
      const { container } = renderTable();

      expect(tooltipOf(headCell(container, "count"))).toBe("42");
    });

    it("leaves a checkbox and a custom element without a tooltip", () => {
      const { container } = renderTable();

      expect(tooltipOf(headCell(container, "checkbox"))).toBeUndefined();
      expect(headCell(container, "custom").querySelector(".custom")).toBeInTheDocument();
      expect(tooltipOf(headCell(container, "custom"))).toBeUndefined();
    });

    it("leaves the cells of the rows as they are", () => {
      const { container } = renderTable();
      const cell = container.querySelector<HTMLElement>(`.TableRow .TableCell[id="value"]`)!;

      expect(cell).toHaveTextContent("Some value");
      expect(cell.querySelector(".badge")).toBeNull();
    });
  });
});
