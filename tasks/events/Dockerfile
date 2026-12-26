FROM node:26-alpine3.24 AS build

ENV HOME=/home/etl
WORKDIR $HOME

RUN apk add git make bash g++ sqlite3pp zlib-dev

# TippeCanoe: https://github.com/felt/tippecanoe/releases
RUN export VERSION_TIPPECANOE='2.79.0' && \
    git clone -c "advice.detachedHead=false" -b "${VERSION_TIPPECANOE}" --depth 1 https://github.com/felt/tippecanoe.git /tmp/tippecanoe && \
    cd /tmp/tippecanoe && \
    make && \
    PREFIX=/usr/local make install && \
    rm -rf /tmp/tippecanoe

FROM node:26-alpine3.24 AS runtime

ENV APP_ROOT=/workspace
WORKDIR $APP_ROOT/tasks/events

COPY --from=build /usr/local/bin/tippecanoe* /usr/local/bin/
COPY --from=build /usr/local/bin/tile-join /usr/local/bin/

RUN apk add --no-cache curl gcompat libstdc++ sqlite-libs zlib \
    gdal-tools gdal-driver-all su-exec

# Unprivileged user the conversion tools are dropped to, so a tool that reads
# an uploaded file cannot read the worker process's files or memory. Default
# on in the image via CHILD_RUN_AS (see tasks/events/src/utils.ts); set it
# empty to disable. Dev, CLI and tests do not set it and run unchanged.
RUN addgroup -S gdal && adduser -S -G gdal -H -s /sbin/nologin gdal
ENV CHILD_RUN_AS=gdal

# PMTiles: https://github.com/protomaps/go-pmtiles/releases
RUN export VERSION_PMTILES='1.28.3' && \
    curl -L "https://github.com/protomaps/go-pmtiles/releases/download/v${VERSION_PMTILES}/go-pmtiles_${VERSION_PMTILES}_Linux_x86_64.tar.gz" > /tmp/pmtiles.tar.gz && \
    tar -xzvf /tmp/pmtiles.tar.gz && \
    mv pmtiles /usr/local/bin/

COPY tasks/events/package*.json ./

RUN npm install

COPY tasks/events/ ./
COPY api/derived-types.d.ts $APP_ROOT/api/derived-types.d.ts

RUN npm run build

CMD ["npm", "run", "prod"]
