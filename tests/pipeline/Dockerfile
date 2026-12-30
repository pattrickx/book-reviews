FROM docker:29-dind
RUN apk add --no-cache bash coreutils findutils tar gzip curl git python3 py3-yaml sudo shadow openssl nginx \
 && (getent group docker >/dev/null || addgroup -S docker) \
 && adduser -D -s /bin/bash -G docker ubuntu \
 && echo 'ubuntu ALL=(ALL) NOPASSWD: ALL' > /etc/sudoers.d/ubuntu \
 && chmod 0440 /etc/sudoers.d/ubuntu \
 && echo 'Defaults secure_path="/harness/shims:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"' > /etc/sudoers.d/secure_path \
 && chmod 0440 /etc/sudoers.d/secure_path \
 && printf '\nENV_PATH /harness/shims:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\nENV_SUPATH /harness/shims:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin\n' >> /etc/login.defs
COPY . /harness
COPY shims/ /harness/shims/
RUN chmod 0755 /harness/shims/*
ENV PATH="/harness/shims:/usr/local/sbin:/usr/local/bin:/usr/sbin:/usr/bin:/sbin:/bin"
WORKDIR /harness
ENTRYPOINT ["/harness/entrypoint.sh"]
