#!/bin/sh
# One copy every night at 03:30 Cairo time, and one right away if the last night was missed.
trap 'exit 0' TERM INT
while true; do
  today=$(date +%F)
  if [ "$(date +%H%M)" -ge 0330 ] || [ -z "$(find /backups -name 'db-*.dump' -mtime -1 2>/dev/null | head -1)" ]; then
    [ -e "/backups/db-$today.dump" ] || backup.sh || echo "[backup] FAILED, trying again in 10 minutes"
  fi
  sleep 600 &
  wait $!
done
