FROM wordpress:php8.4-apache
RUN apt-get update \
  && apt-get install -y --no-install-recommends openssh-server mariadb-client procps \
  && rm -rf /var/lib/apt/lists/* /etc/ssh/ssh_host_* \
  && mkdir -p /run/sshd
COPY --from=wordpress:cli /usr/local/bin/wp /usr/local/bin/wp
# Hosting packages run PHP and SSH as the same user: "web" is another name for www-data (uid 33).
RUN useradd --non-unique --uid 33 --gid 33 --create-home --home-dir /home/web --shell /bin/bash web
# With pam_limits, sshd in a container refused about one session in 4000 ("pam_open_session(): Permission denied", exit code
# 254); without it none in 15000.
RUN sed -i '/pam_limits/d' /etc/pam.d/sshd
COPY start.sh /usr/local/bin/start.sh
CMD ["bash", "/usr/local/bin/start.sh"]
