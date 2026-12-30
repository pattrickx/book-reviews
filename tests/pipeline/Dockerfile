FROM docker:29-dind
RUN apk add --no-cache bash coreutils findutils tar gzip curl git python3 py3-yaml sudo shadow openssl nginx
COPY . /harness
WORKDIR /harness
ENTRYPOINT ["/harness/entrypoint.sh"]
