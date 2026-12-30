FROM debian:13-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssh-server fish \
  && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_* \
  && mkdir -p /run/sshd
# Not in PATH, like Docker on macOS for a login without an interactive shell.
COPY --from=docker:27 /usr/local/bin/docker /opt/docker/docker
RUN useradd --create-home --shell /usr/bin/fish admin
COPY start.sh /usr/local/bin/start.sh
CMD ["bash", "/usr/local/bin/start.sh"]
