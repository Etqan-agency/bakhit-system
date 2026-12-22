#!/bin/sh
# backup.sh [name]: the database as one compressed file, and every uploaded file.
# The database goes first. A file is written before the row that points at it, so none of them is missing.
set -eu
umask 077
name=${1:-$(date +%F)}
dump="/backups/db-$name.dump"

pg_dump --format=custom --compress=9 --file="$dump.part"
# A file that cannot be read back is not a backup.
pg_restore --list "$dump.part" > /dev/null
# Uploaded files never change and have random names, so only the new ones are copied. Not with cp: the one in this
# image skips the whole folder with -n, and would keep half a file after a power cut.
rclone copy /storage /backups/files --size-only

if [ -n "${BUCKET:-}" ]; then
  rclone copyto "$dump.part" "away:$BUCKET/db/db-$name.dump" --s3-no-check-bucket
  rclone copy /backups/files "away:$BUCKET/files" --s3-no-check-bucket --size-only
  rclone delete "away:$BUCKET/db" --min-age "${KEEP_DAYS}d"
fi

mv "$dump.part" "$dump"
find /backups -maxdepth 1 -name 'db-*.dump' -mtime "+$KEEP_DAYS" -delete
# The worker reads the age of this one and writes to the general manager when it gets old.
date +%FT%T%z > /backups/last-success
chmod 711 /backups
chmod 644 /backups/last-success
echo "[backup] $(basename "$dump") $(du -h "$dump" | cut -f1), $(find /backups/files -type f | wc -l) files${BUCKET:+, copied to $BUCKET}"
