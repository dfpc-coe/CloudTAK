FROM node:26-alpine3.24

ENV APP_ROOT=/workspace
WORKDIR $APP_ROOT/tasks/retention

RUN apk add --no-cache gcompat

COPY tasks/retention/package*.json ./

RUN npm install

COPY tasks/retention/ ./

RUN npm run lint \
    && npm run build

CMD ["npm", "run", "run-once"]
