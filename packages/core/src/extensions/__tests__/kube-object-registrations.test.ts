/**
 * Copyright (c) Freelens Authors. All rights reserved.
 * Licensed under MIT License. See LICENSE in root directory for more information.
 */

import { Deployment, KubeObject, Pod } from "@freelensapp/kube-object";
import { computed } from "mobx";
import { describe, expect, it } from "vitest";
import { LensExtensionKubeObject } from "../common-api/k8s-api";
import * as extensions from "../extension-api";
import { columnsFor, detailsFor, listColumnsFor, menuItemFor } from "../renderer-api/kube-object-registrations";

import type { CustomResourceColumnProps } from "../../renderer/components/custom-resources/custom-resource-columns-registration";
import type { KubeObjectDetailsProps } from "../../renderer/components/kube-object-details/kube-object-details";
import type { KubeObjectMenuItemProps } from "../../renderer/components/kube-object-menu/kube-object-menu-registration";

class Example extends LensExtensionKubeObject<any, unknown, { replicas: number }> {
  static readonly kind = "Example";
  static readonly namespaced = true;
  static readonly apiBase = "/apis/example.com/v1/examples";
  static readonly crd = {
    apiVersions: ["example.com/v1", "example.com/v1beta1"],
    plural: "examples",
    singular: "example",
  };
}

class WithoutKind extends KubeObject {
  static readonly apiBase = "/apis/example.com/v1/withoutkinds";
}

class WithoutApiVersions extends KubeObject {
  static readonly kind = "WithoutApiVersions";
}

class WithUnparseableApiBase extends KubeObject {
  static readonly kind = "WithUnparseableApiBase";
  static readonly apiBase = "not-a-kube-api-path";
}

class WithEmptyCrd extends LensExtensionKubeObject {
  static readonly kind = "WithEmptyCrd";
  static readonly crd = { apiVersions: [], plural: "withemptycrds", singular: "withemptycrd" };
}

const PodDetails = (_props: KubeObjectDetailsProps<Pod>) => null;
const DeploymentDetails = (_props: KubeObjectDetailsProps<Deployment>) => null;
const ExampleDetails = (_props: KubeObjectDetailsProps<Example>) => null;
const AnyDetails = (_props: KubeObjectDetailsProps<KubeObject>) => null;
const PodMenuItem = (_props: KubeObjectMenuItemProps<Pod>) => null;
const DeploymentMenuItem = (_props: KubeObjectMenuItemProps<Deployment>) => null;
const ExampleMenuItem = (_props: KubeObjectMenuItemProps<Example>) => null;
const AnyMenuItem = (_props: KubeObjectMenuItemProps<KubeObject>) => null;
const ExampleColumn = (_props: CustomResourceColumnProps<Example>) => null;
const AnyColumn = (_props: CustomResourceColumnProps<KubeObject>) => null;

describe("Renderer.K8sApi registration helpers", () => {
  it("are reachable through the Renderer namespace", () => {
    expect(extensions.Renderer.K8sApi.detailsFor).toBe(detailsFor);
    expect(extensions.Renderer.K8sApi.menuItemFor).toBe(menuItemFor);
    expect(extensions.Renderer.K8sApi.columnsFor).toBe(columnsFor);
  });

  describe("detailsFor", () => {
    it("derives kind and apiVersions from the apiBase of a core-group class", () => {
      expect(detailsFor(Pod, { Details: PodDetails })).toEqual({
        kind: "Pod",
        apiVersions: ["v1"],
        components: { Details: PodDetails },
      });
    });

    it("derives kind and apiVersions from the apiBase of a named-group class", () => {
      expect(detailsFor(Deployment, { Details: DeploymentDetails })).toEqual({
        kind: "Deployment",
        apiVersions: ["apps/v1"],
        components: { Details: DeploymentDetails },
      });
    });

    it("takes apiVersions from the crd of a LensExtensionKubeObject subclass", () => {
      expect(detailsFor(Example, { Details: ExampleDetails }).apiVersions).toEqual([
        "example.com/v1",
        "example.com/v1beta1",
      ]);
    });

    it("prefers explicit apiVersions over the crd and the apiBase", () => {
      expect(detailsFor(Example, { Details: ExampleDetails, apiVersions: ["example.com/v2"] }).apiVersions).toEqual([
        "example.com/v2",
      ]);
      expect(
        detailsFor(Deployment, { Details: DeploymentDetails, apiVersions: ["apps/v1", "extensions/v1beta1"] })
          .apiVersions,
      ).toEqual(["apps/v1", "extensions/v1beta1"]);
    });

    it("returns a copy of the apiVersions it was given", () => {
      const crdApiVersions = Example.crd.apiVersions;
      const registration = detailsFor(Example, { Details: ExampleDetails });

      registration.apiVersions.push("example.com/v2");

      expect(crdApiVersions).toEqual(["example.com/v1", "example.com/v1beta1"]);
    });

    it("passes priority and visible through", () => {
      const visible = computed(() => true);

      expect(detailsFor(Pod, { Details: PodDetails, priority: 10, visible })).toEqual({
        kind: "Pod",
        apiVersions: ["v1"],
        components: { Details: PodDetails },
        priority: 10,
        visible,
      });
    });

    it("throws for a class without kind", () => {
      expect(() => detailsFor(WithoutKind, { Details: AnyDetails })).toThrow(
        'detailsFor(WithoutKind): the class has no static "kind"',
      );
    });

    it("throws for a class without any source of apiVersions", () => {
      expect(() => detailsFor(WithoutApiVersions, { Details: AnyDetails })).toThrow(
        'detailsFor(WithoutApiVersions): no "apiVersions" given',
      );
      expect(() => detailsFor(WithUnparseableApiBase, { Details: AnyDetails })).toThrow(
        'detailsFor(WithUnparseableApiBase): no "apiVersions" given',
      );
    });

    it("throws for empty apiVersions", () => {
      expect(() => detailsFor(Pod, { Details: PodDetails, apiVersions: [] })).toThrow(
        'detailsFor(Pod): "apiVersions" is empty',
      );
      expect(() => detailsFor(WithEmptyCrd, { Details: AnyDetails })).toThrow(
        'detailsFor(WithEmptyCrd): "crd.apiVersions" is empty',
      );
    });
  });

  describe("menuItemFor", () => {
    it("derives kind and apiVersions from the apiBase of a core-group class", () => {
      expect(menuItemFor(Pod, { MenuItem: PodMenuItem })).toEqual({
        kind: "Pod",
        apiVersions: ["v1"],
        components: { MenuItem: PodMenuItem },
      });
    });

    it("derives kind and apiVersions from the apiBase of a named-group class", () => {
      expect(menuItemFor(Deployment, { MenuItem: DeploymentMenuItem })).toEqual({
        kind: "Deployment",
        apiVersions: ["apps/v1"],
        components: { MenuItem: DeploymentMenuItem },
      });
    });

    it("takes apiVersions from the crd of a LensExtensionKubeObject subclass", () => {
      expect(menuItemFor(Example, { MenuItem: ExampleMenuItem }).apiVersions).toEqual([
        "example.com/v1",
        "example.com/v1beta1",
      ]);
    });

    it("prefers explicit apiVersions over the crd", () => {
      expect(menuItemFor(Example, { MenuItem: ExampleMenuItem, apiVersions: ["example.com/v2"] }).apiVersions).toEqual([
        "example.com/v2",
      ]);
    });

    it("passes visible through", () => {
      const visible = computed(() => false);

      expect(menuItemFor(Pod, { MenuItem: PodMenuItem, visible })).toEqual({
        kind: "Pod",
        apiVersions: ["v1"],
        components: { MenuItem: PodMenuItem },
        visible,
      });
    });

    it("throws for a class without kind", () => {
      expect(() => menuItemFor(WithoutKind, { MenuItem: AnyMenuItem })).toThrow(
        'menuItemFor(WithoutKind): the class has no static "kind"',
      );
    });

    it("throws for a class without any source of apiVersions", () => {
      expect(() => menuItemFor(WithoutApiVersions, { MenuItem: AnyMenuItem })).toThrow(
        'menuItemFor(WithoutApiVersions): no "apiVersions" given',
      );
    });
  });

  describe("listColumnsFor", () => {
    const SecurityCell = ({ object }: { object: Pod }) => object.getName();

    it("derives kind and apiVersions and keeps the columns", () => {
      const registration = listColumnsFor(Pod, {
        columns: [{ id: "security", title: "Security", Render: SecurityCell, sortBy: (pod) => pod.getName() }],
      });

      expect(registration.kind).toBe("Pod");
      expect(registration.apiVersions).toEqual(["v1"]);
      expect(registration.columns).toHaveLength(1);
      expect(registration.columns[0]?.id).toBe("security");
      expect(registration.columns[0]?.title).toBe("Security");
    });

    it("throws when a column has no Render", () => {
      expect(() =>
        listColumnsFor(Pod, { columns: [{ id: "security", title: "Security", Render: undefined as never }] }),
      ).toThrow('listColumnsFor(Pod): column "security" has no "Render"');
    });

    it("throws when column ids repeat", () => {
      expect(() =>
        listColumnsFor(Pod, {
          columns: [
            { id: "security", title: "Security", Render: SecurityCell },
            { id: "security", title: "Again", Render: SecurityCell },
          ],
        }),
      ).toThrow('listColumnsFor(Pod): column id "security" is repeated');
    });
  });

  describe("columnsFor", () => {
    it("derives kind and apiVersions from the class, and keeps the columns", () => {
      expect(columnsFor(Example, { columns: { Ready: { Render: ExampleColumn }, Status: { hidden: true } } })).toEqual({
        kind: "Example",
        apiVersions: ["example.com/v1", "example.com/v1beta1"],
        columns: { Ready: { Render: ExampleColumn }, Status: { hidden: true } },
      });
    });

    it("prefers explicit apiVersions over the crd", () => {
      expect(
        columnsFor(Example, { columns: { Ready: { Render: ExampleColumn } }, apiVersions: ["example.com/v2"] })
          .apiVersions,
      ).toEqual(["example.com/v2"]);
    });

    it("derives apiVersions from the apiBase of a class without crd", () => {
      expect(columnsFor(Deployment, { columns: { Ready: { hidden: true } } }).apiVersions).toEqual(["apps/v1"]);
    });

    it("throws for a class without kind", () => {
      expect(() => columnsFor(WithoutKind, { columns: { Ready: { Render: AnyColumn } } })).toThrow(
        'columnsFor(WithoutKind): the class has no static "kind"',
      );
    });

    it("throws for a class without any source of apiVersions", () => {
      expect(() => columnsFor(WithoutApiVersions, { columns: { Ready: { Render: AnyColumn } } })).toThrow(
        'columnsFor(WithoutApiVersions): no "apiVersions" given',
      );
    });

    it("throws for empty apiVersions", () => {
      expect(() => columnsFor(Example, { columns: { Ready: { hidden: true } }, apiVersions: [] })).toThrow(
        'columnsFor(Example): "apiVersions" is empty',
      );
      expect(() => columnsFor(WithEmptyCrd, { columns: { Ready: { hidden: true } } })).toThrow(
        'columnsFor(WithEmptyCrd): "crd.apiVersions" is empty',
      );
    });

    it("throws for a column with neither Render nor hidden: true", () => {
      expect(() => columnsFor(Example, { columns: { Ready: {} as never } })).toThrow(
        'columnsFor(Example): columns["Ready"] has neither "Render" nor "hidden: true"',
      );
      expect(() => columnsFor(Example, { columns: { Ready: { hidden: false } as never } })).toThrow(
        'columnsFor(Example): columns["Ready"] has "hidden" that is not true',
      );
    });

    it("throws for a column with both Render and hidden: true", () => {
      expect(() =>
        columnsFor(Example, { columns: { Ready: { Render: ExampleColumn, hidden: true } as never } }),
      ).toThrow('columnsFor(Example): columns["Ready"] has both "Render" and "hidden: true"');
    });

    it("throws for columns that is not an object", () => {
      expect(() => columnsFor(Example, { columns: [] as never })).toThrow(
        'columnsFor(Example): "columns" is not an object',
      );
    });
  });
});
