FROM debian:13-slim
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssh-server fish \
  && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_* \
  && mkdir -p /run/sshd
# Where Homebrew puts it: not in PATH for a login without an interactive shell, as on macOS.
COPY --from=docker:27 /usr/local/bin/docker /opt/homebrew/bin/docker
RUN useradd --create-home --shell /usr/bin/fish admin
RUN sed -i '/pam_limits/d' /etc/pam.d/sshd # see ../site/Dockerfile
COPY start.sh /usr/local/bin/start.sh
CMD ["bash", "/usr/local/bin/start.sh"]
