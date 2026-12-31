/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Copyright (c) OpenLens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { beforeEach, describe, expect, it, vi } from "vitest";
import "@testing-library/jest-dom/vitest";

import { computed } from "mobx";
import directoryForUserDataInjectable from "../../../common/app-paths/directory-for-user-data/directory-for-user-data.injectable";
import rendererExtensionsInjectable from "../../../extensions/renderer-extensions.injectable";
import { getDiForUnitTesting } from "../../getDiForUnitTesting";
import { renderFor } from "../test-utils/renderFor";
import { Select } from "./select";

import type { DiContainer } from "@ogre-tools/injectable";

import type { LensRendererExtension } from "../../../extensions/lens-renderer-extension";
import type { DiRender } from "../test-utils/renderFor";
import type { SelectOption } from "./select";

describe("<Select />", () => {
  let di: DiContainer;
  let render: DiRender;

  beforeEach(() => {
    di = getDiForUnitTesting();
    render = renderFor(di);

    di.override(directoryForUserDataInjectable, () => "/some-directory-for-user-data");
    di.override(rendererExtensionsInjectable, () => computed(() => [] as LensRendererExtension[]));
  });

  it("should render the select", async () => {
    const options = [
      {
        label: "Option one label",
        value: "optionOneValue",
      },
      {
        label: "Option two label",
        value: "optionTwoValue",
      },
    ];

    const onChange = vi.fn();

    const { container } = render(<Select id="some-test-input" onChange={onChange} options={options} />);

    expect(container).toBeInstanceOf(HTMLElement);
  });

  it("should show selected option", async () => {
    const options = [
      {
        label: "Option one label",
        value: "optionOneValue",
      },
      {
        label: "Option two label",
        value: "optionTwoValue",
      },
    ];

    const onChange = vi.fn();

    const { container } = render(<Select value={options[0].value} onChange={onChange} options={options} />);
    const selectedValueContainer = container.querySelector(".Select__single-value");

    expect(selectedValueContainer?.textContent).toBe(options[0].label);
  });

  it("should reflect to change value", async () => {
    const options = [
      {
        label: "Option one label",
        value: "optionOneValue",
      },
      {
        label: "Option two label",
        value: "optionTwoValue",
      },
    ];

    const onChange = vi.fn();

    const { container, rerender } = render(<Select value={options[0].value} onChange={onChange} options={options} />);
    const selectedValueContainer = container.querySelector(".Select__single-value");

    expect(selectedValueContainer?.textContent).toBe(options[0].label);

    rerender(<Select value={options[1].value} onChange={onChange} options={options} />);

    expect(container.querySelector(".Select__single-value")?.textContent).toBe(options[1].label);
  });

  it("should unselect value if null is passed as a value", async () => {
    const options = [
      {
        label: "Option one label",
        value: "optionOneValue",
      },
      {
        label: "Option two label",
        value: "optionTwoValue",
      },
    ];

    const onChange = vi.fn();

    const { container, rerender } = render(<Select value={options[0].value} onChange={onChange} options={options} />);
    const selectedValueContainer = container.querySelector(".Select__single-value");

    expect(selectedValueContainer?.textContent).toBe(options[0].label);

    rerender(<Select<string, SelectOption<string>> value={null} onChange={onChange} options={options} />);

    expect(container.querySelector(".Select__single-value")).not.toBeInTheDocument();
  });

  it("should unselect value if undefined is passed as a value", async () => {
    const options = [
      {
        label: "Option one label",
        value: "optionOneValue",
      },
      {
        label: "Option two label",
        value: "optionTwoValue",
      },
    ];

    const onChange = vi.fn();

    const { container, rerender } = render(<Select value={options[0].value} onChange={onChange} options={options} />);
    const selectedValueContainer = container.querySelector(".Select__single-value");

    expect(selectedValueContainer?.textContent).toBe(options[0].label);

    rerender(<Select<string, SelectOption<string>> value={undefined} onChange={onChange} options={options} />);

    expect(container.querySelector(".Select__single-value")).not.toBeInTheDocument();
  });

  it("filters the options by label by default, also when the values are symbols", () => {
    const options = [
      { label: "Option one label", value: Symbol("one") },
      { label: "Option two label", value: Symbol("two") },
    ];

    const { container } = render(
      <Select
        menuIsOpen
        menuPortalTarget={null}
        inputValue="two"
        onInputChange={vi.fn()}
        onChange={vi.fn()}
        options={options}
      />,
    );
    const shownOptions = [...container.querySelectorAll(".Select__option")].map((option) => option.textContent);

    expect(shownOptions).toEqual(["Option two label"]);
  });

  it("filters the options with the filter the caller supplies", () => {
    const options = [
      { label: "Option one label", value: "optionOneValue" },
      { label: "Option two label", value: "optionTwoValue" },
    ];

    const { container } = render(
      <Select
        menuIsOpen
        menuPortalTarget={null}
        inputValue="one"
        onInputChange={vi.fn()}
        onChange={vi.fn()}
        options={options}
        filterOption={(option) => option.data.value === "optionTwoValue"}
      />,
    );
    const shownOptions = [...container.querySelectorAll(".Select__option")].map((option) => option.textContent);

    expect(shownOptions).toEqual(["Option two label"]);
  });

  it("keeps an open menu when it renders again, and begins at the first option again for another text", () => {
    const select = (inputValue: string) => (
      <Select
        menuIsOpen
        menuPortalTarget={null}
        inputValue={inputValue}
        onInputChange={vi.fn()}
        onChange={vi.fn()}
        options={[{ label: "Option one label", value: "one" }]}
      />
    );
    const { container, rerender } = render(select("o"));
    const menu = container.querySelector(".Select__menu-list");

    rerender(select("o"));
    expect(menu).toBeInTheDocument();
    expect(container.querySelector(".Select__menu-list")).toBe(menu);

    rerender(select("on"));
    expect(container.querySelector(".Select__menu-list")).toBeInTheDocument();
    expect(menu).not.toBeInTheDocument();
  });
});
