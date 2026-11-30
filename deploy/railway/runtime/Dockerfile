ARG NGERTIIN_RUNTIME_IMAGE=ngertiin-runtime:local
FROM ${NGERTIIN_RUNTIME_IMAGE}
USER root
# Railway mounts one volume per service. Keep workspaces on the home volume too.
RUN rmdir /workspace && ln -s /home/node/workspace /workspace
COPY --chmod=755 start.sh /usr/local/bin/ngertiin-railway-start
ENTRYPOINT ["tini", "--", "/usr/local/bin/ngertiin-railway-start"]
CMD ["openab", "run", "-c", "/etc/openab/config.toml"]
