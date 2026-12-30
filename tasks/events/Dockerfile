FROM node:26-alpine3.24 AS build

ENV HOME=/home/etl
WORKDIR $HOME

RUN apk add git make bash g++ sqlite3pp zlib-dev jemalloc-dev

# TippeCanoe: https://github.com/felt/tippecanoe/releases
RUN export VERSION_TIPPECANOE='2.79.0' && \
    git clone -c "advice.detachedHead=false" -b "${VERSION_TIPPECANOE}" --depth 1 https://github.com/felt/tippecanoe.git /tmp/tippecanoe && \
    cd /tmp/tippecanoe && \
    make -j "$(nproc)" LDFLAGS=-ljemalloc && \
    PREFIX=/usr/local make install && \
    rm -rf /tmp/tippecanoe

FROM node:26-alpine3.24 AS runtime

ENV APP_ROOT=/workspace
WORKDIR $APP_ROOT/tasks/events

COPY --from=build /usr/local/bin/tippecanoe* /usr/local/bin/
COPY --from=build /usr/local/bin/tile-join /usr/local/bin/

RUN apk add --no-cache curl gcompat libstdc++ sqlite-libs zlib jemalloc \
    gdal-tools gdal-driver-all su-exec

# First of the range of unprivileged users the conversion tools run as, one
# per concurrent import (see CHILD_RUN_AS in tasks/events/src/utils.ts)
RUN addgroup -S -g 20000 gdal && adduser -S -u 20000 -G gdal -H -s /sbin/nologin gdal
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
