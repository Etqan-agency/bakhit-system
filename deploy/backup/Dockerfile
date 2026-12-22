# The same major version as the database: an older pg_dump refuses a newer server.
FROM postgres:17-alpine
RUN apk add --no-cache rclone tzdata
COPY *.sh /usr/local/bin/
ENTRYPOINT []
CMD ["schedule.sh"]
