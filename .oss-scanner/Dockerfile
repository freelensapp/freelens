# Build environment for the OSS Scanner of Anthropic (https://github.com/anthropics/oss-scanner).
#
# The scanner builds this file with a checkout of the repository as the build context and then works in the image as
# root and without a network, so whatever the build, the tests or the application need has to be fetched here.
FROM node:24-bookworm

ENV DEBIAN_FRONTEND=noninteractive \
    DO_NOT_TRACK=1 \
    LANG=C.UTF-8 \
    LC_ALL=C.UTF-8

# The shared libraries of Electron, and Xvfb with D-Bus to start the application without a display.
RUN apt-get update && apt-get install -y --no-install-recommends \
      ca-certificates curl dbus dbus-x11 git python3 xauth xvfb xz-utils \
      libasound2 libatk-bridge2.0-0 libgbm1 libgtk-3-0 libnotify4 libnss3 libsecret-1-0 libxss1 libxtst6 \
    && rm -rf /var/lib/apt/lists/*

COPY . /src
WORKDIR /src

# The versions of Node and pnpm come from the repository. With any other pnpm, the one that packageManager names would
# be downloaded at the first command, which fails without a network.
RUN set -eu; \
    node_version="$(tr -d 'v[:space:]' < .nvmrc)"; \
    case "$(dpkg --print-architecture)" in amd64) arch=x64 ;; *) arch=arm64 ;; esac; \
    archive="node-v${node_version}-linux-${arch}.tar.xz"; \
    cd /tmp; \
    curl --proto '=https' --tlsv1.2 -fsSLO "https://nodejs.org/dist/v${node_version}/${archive}"; \
    curl --proto '=https' --tlsv1.2 -fsSL "https://nodejs.org/dist/v${node_version}/SHASUMS256.txt" \
      | grep " ${archive}\$" | sha256sum -c -; \
    tar -xJf "${archive}" -C /usr/local --strip-components=1 --no-same-owner; \
    rm "${archive}"; \
    cd /src; \
    npm install --global "$(node -p 'require("./package.json").packageManager')"

# Electron downloads its binary on the first use, not when it is installed.
RUN pnpm install --frozen-lockfile \
    && pnpm --filter freelens exec install-electron

# Also downloads kubectl, helm and freelens-k8s-proxy, checked against freelens/binaries.lock.json.
RUN pnpm build

# Chromium refuses to start as root with its sandbox on.
ENV ELECTRON_DISABLE_SANDBOX=1 \
    pnpm_config_offline=true
