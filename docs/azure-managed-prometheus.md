# Azure Managed Prometheus

Freelens includes a Prometheus provider for
[Azure Monitor managed service for Prometheus](https://learn.microsoft.com/en-us/azure/azure-monitor/metrics/prometheus-metrics-overview)
on Azure Kubernetes Service (AKS) and Azure Arc-enabled Kubernetes. It reads
cluster, node, pod, container, persistent volume claim, and optional NGINX
Ingress metrics directly from an Azure Monitor workspace without requiring a
self-hosted Prometheus server or an in-cluster query proxy.

## Prerequisites

- Azure Monitor managed service for Prometheus enabled on the cluster
  (`ama-metrics` add-on).
- The **Monitoring Data Reader** role on the Azure Monitor workspace for the
  Microsoft Entra ID identity you authenticate with.
- Either `kubelogin` configured in your kubeconfig `exec` credential plugin
  (reused directly for `azurecli`, `spn`, `msi`, `azd`, `workloadidentity`, and
  `azurepipelines` login modes) or the Azure CLI (`az`) available on `PATH` and
  signed in. Standard AKS kubeconfigs that use `devicecode` or the first-party
  AKS public client automatically fall back to `az account get-access-token`.

## Configuring a cluster

1. Open **Cluster Settings → Metrics** for your cluster.
2. Under **Prometheus**, select **Azure Managed Prometheus**.
3. Set **Azure Monitor workspace query endpoint** to your workspace's PromQL
   endpoint (for example,
   `https://<workspace>-<id>.<region>.prometheus.monitor.azure.com`).

   You can copy this URL from the Azure Monitor workspace **Overview** page in
   the Azure Portal, or fetch it with Azure CLI:

   ```sh
   az monitor account show \
     --name <workspace-name> \
     --resource-group <resource-group> \
     --query metrics.prometheusQueryEndpoint -o tsv
   ```

4. _(Optional)_ If multiple clusters send metrics to the same Azure Monitor
   workspace, set **Cluster name filter** to the cluster name so queries filter
   by `cluster="<name>"`. Leave it empty for a single-cluster workspace.

### Using an in-cluster query proxy instead

When the Azure Monitor workspace is only reachable over Private Link from inside
the cluster, leave **Azure Monitor workspace query endpoint** empty and set
**Prometheus service address** to `<namespace>/<service>:<port>` for your
in-cluster proxy service. Freelens routes queries through the Kubernetes API
service proxy while still using the Azure Managed Prometheus query format.

## How authentication works

When a workspace query endpoint is configured, Freelens validates that it is an
HTTPS Azure Monitor Managed Prometheus endpoint
(`*.prometheus.monitor.azure.{com,us,cn}`) and acquires Microsoft Entra ID
bearer tokens automatically in the main process:

1. If the cluster's kubeconfig user configures `kubelogin` in a compatible mode
   (such as `azurecli`, `spn`, `msi`, `azd`, `workloadidentity`, or
   `azurepipelines` without the AKS-only first-party client ID), Freelens
   invokes the same `kubelogin` command and flags (`--login`, `--tenant-id`,
   `--client-id`, `--environment`, and `exec.env`), replacing `--server-id` with
   the Azure Monitor Prometheus resource audience and stripping AKS-only flags
   (`--pop-enabled`, `--pop-claims`, `--legacy`).
2. Otherwise—including default `az aks get-credentials` (`devicecode`)
   kubeconfigs, `--admin` certificates, Azure Arc clusters, or when `kubelogin`
   is not found on `PATH`—Freelens falls back to
   `az account get-access-token --resource <audience> --output json` (passing
   `--tenant` when a valid tenant ID or domain is configured for `kubelogin`).

The resource audience is derived from the endpoint host so public and sovereign
Azure clouds work automatically:

| Cloud               | Endpoint suffix                 | Token audience                         |
| ------------------- | ------------------------------- | -------------------------------------- |
| Azure Public Cloud  | `.prometheus.monitor.azure.com` | `https://prometheus.monitor.azure.com` |
| Azure US Government | `.prometheus.monitor.azure.us`  | `https://prometheus.monitor.azure.us`  |
| Azure China         | `.prometheus.monitor.azure.cn`  | `https://prometheus.monitor.azure.cn`  |

Tokens are cached in memory only (cleared on disconnect, reconnect, or settings
changes) and never written to disk. Concurrent metric queries share a single
in-flight token request, tokens are refreshed before expiration, an HTTP `401`
response triggers one compare-and-refresh retry, and repeated authentication
failures back off for 60 seconds.

## Metrics coverage and ingestion profiles

The provider works with both the default AKS minimal ingestion profile and full
metric collection profiles. Node and container PromQL queries target Linux node
pools (`node_*` and cAdvisor metrics):

- **Cluster overview**: CPU, memory, requests, limits, capacity, allocatable
  capacity, running pods, and root filesystem size/usage.
- **Nodes**: per-node CPU, memory, workload memory, capacity, allocatable
  capacity, and filesystem size/usage.
- **Pods and containers**: CPU and memory usage, requests, limits, network I/O,
  and filesystem reads/writes. Under the minimal ingestion profile, Azure omits
  `container_fs_usage_bytes`, so pod filesystem usage charts remain empty while
  the remaining charts populate normally.
- **Persistent Volume Claims**: used and capacity bytes (`max` across nodes so
  ReadWriteMany shares such as Azure Files are not over-counted).
- **Ingresses**: NGINX Ingress controller metrics when scraped by `ama-metrics`.

## Troubleshooting

- **HTTP `403 Forbidden`**: verify that your Entra ID user or service principal
  has the **Monitoring Data Reader** role on the Azure Monitor workspace.
- **Authentication errors**: verify that your Azure CLI session is active
  (`az login`) or that `kubectl` can authenticate with `kubelogin`.
- **Mixed metrics from multiple clusters**: set **Cluster name filter** to the
  exact `cluster` label value emitted by `ama-metrics` for that AKS cluster.
- **Network timeout to the workspace endpoint**: verify that public network
  access is enabled on the Azure Monitor workspace or that your workstation has
  network reachability to its Private Endpoint; otherwise route through an
  in-cluster proxy service.
