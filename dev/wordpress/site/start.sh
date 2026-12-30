#!/bin/bash
set -euo pipefail
echo "web:$WPA_PASSWORD" | chpasswd
install -d -m 700 -o web -g www-data /home/web/.ssh
echo "$WPA_PUBLIC_KEY" > /home/web/.ssh/authorized_keys
chown web:www-data /home/web/.ssh/authorized_keys
chmod 600 /home/web/.ssh/authorized_keys
ssh-keygen -A >/dev/null
/usr/sbin/sshd -o PasswordAuthentication=yes -o KbdInteractiveAuthentication=no -o PermitRootLogin=no -o AllowUsers=web
unset WPA_PASSWORD WPA_PUBLIC_KEY
exec docker-entrypoint.sh apache2-foreground
