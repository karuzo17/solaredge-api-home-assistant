ARG BUILD_FROM
# hadolint ignore=DL3006
FROM ${BUILD_FROM}

ENV LANG=C.UTF-8

RUN apk add --no-cache nodejs npm jq

WORKDIR /app

# Add-on build context is this folder (the Supervisor builds each add-on with
# its own directory as context), so all paths are local.
COPY package.json ./
COPY src ./src

# Zero runtime deps today, but keep the install hook in case that changes.
RUN npm install --omit=dev --no-audit --no-fund || true

COPY run.sh /run.sh
RUN chmod +x /run.sh

CMD ["/run.sh"]
