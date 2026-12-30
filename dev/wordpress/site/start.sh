#!/bin/bash
set -euo pipefail
echo "web:$WPA_PASSWORD" | chpasswd
install -d -m 700 -o web -g www-data /home/web/.ssh
echo "$WPA_PUBLIC_KEY" > /home/web/.ssh/authorized_keys
chown web:www-data /home/web/.ssh/authorized_keys
chmod 600 /home/web/.ssh/authorized_keys
ssh-keygen -A >/dev/null
# Port 22 offers both ways to ask for a password, port 2222 only the one in which the server words the question
# (keyboard-interactive). The tests fail to log in on purpose; sshd would shut them out for a while.
start_sshd() {
  /usr/sbin/sshd -p "$1" -E "/var/log/sshd-$1.log" -o UsePAM=yes -o KbdInteractiveAuthentication=yes -o PasswordAuthentication="$2" \
    -o PerSourcePenalties=no -o PermitRootLogin=no -o AllowUsers=web
}
start_sshd 22 yes
start_sshd 2222 no
unset WPA_PASSWORD WPA_PUBLIC_KEY
exec docker-entrypoint.sh apache2-foreground
