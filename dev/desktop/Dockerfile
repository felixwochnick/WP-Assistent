# Builds and tests the desktop app on the system for which it is published (the oldest one: its glibc and WebKitGTK).
# Used by run.sh; the release workflow does the same on a GitHub runner with Ubuntu 22.04.
FROM ubuntu:22.04
ARG UID=1000
ENV DEBIAN_FRONTEND=noninteractive RUSTUP_HOME=/opt/rust CARGO_HOME=/opt/cargo
ENV PATH=/opt/cargo/bin:/opt/node/bin:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin
RUN apt-get update && apt-get install -y --no-install-recommends \
      build-essential ca-certificates curl file git sudo xz-utils \
      libwebkit2gtk-4.1-dev libayatana-appindicator3-dev librsvg2-dev libssl-dev patchelf xdg-utils \
      xvfb dbus dbus-x11 webkit2gtk-driver gnome-keyring libsecret-tools openssh-client \
  && rm -rf /var/lib/apt/lists/*
RUN curl -fsSL https://sh.rustup.rs | sh -s -- -y --profile minimal --component clippy --component rustfmt
RUN set -e; v=24.24.0; a=$(dpkg --print-architecture | sed s/amd64/x64/); f=node-v$v-linux-$a.tar.xz; \
    curl -fsSLO https://nodejs.org/dist/v$v/$f; curl -fsSL https://nodejs.org/dist/v$v/SHASUMS256.txt | grep " $f\$" | sha256sum -c; \
    mkdir /opt/node; tar -C /opt/node --strip-components=1 -xf $f; rm $f; npm install -g pnpm@12.29.0
RUN useradd -m -u $UID builder && chown -R builder /opt/cargo /opt/rust && echo 'builder ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/builder
USER builder
