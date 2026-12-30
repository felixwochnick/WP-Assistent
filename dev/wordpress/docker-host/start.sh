#!/bin/bash
set -euo pipefail
# The Docker socket belongs to a group whose number differs between machines.
gid=$(stat -c %g /var/run/docker.sock)
group=$(getent group "$gid" | cut -d: -f1 || true)
if [ -z "$group" ]; then group=dockersock; groupadd --gid "$gid" "$group"; fi
usermod -aG "$group" admin
install -d -m 700 -o admin -g admin /home/admin/.ssh
echo "$WPA_PUBLIC_KEY" > /home/admin/.ssh/authorized_keys
chown admin:admin /home/admin/.ssh/authorized_keys
chmod 600 /home/admin/.ssh/authorized_keys
ssh-keygen -A >/dev/null
unset WPA_PUBLIC_KEY
# The tests fail to log in on purpose; sshd would shut them out for a while.
exec /usr/sbin/sshd -D -e -o PasswordAuthentication=no -o KbdInteractiveAuthentication=no -o PerSourcePenalties=no -o PermitRootLogin=no -o AllowUsers=admin
