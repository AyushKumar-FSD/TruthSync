FROM node:22-bookworm-slim AS client
WORKDIR /ui
COPY package*.json ./
RUN npm ci --no-audit --no-fund
COPY src src
COPY showcase showcase
COPY evaluation/results.json evaluation/
COPY public public
COPY tsconfig.json vite.config.js index.html ./
RUN npm run build

FROM python:3.12-slim-bookworm
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 TRUTHSYNC_DATA=/app/data PORT=8000
WORKDIR /app
RUN apt-get update && apt-get install -y --no-install-recommends libgl1 libglib2.0-0 libgomp1 ca-certificates && rm -rf /var/lib/apt/lists/*
COPY requirements.lock ./
RUN python -m pip install --no-cache-dir -r requirements.lock
COPY download_model.py ./
RUN python download_model.py && useradd -u 10001 -m truthsync && mkdir data && chown truthsync data
COPY server server
COPY evaluation/results.json evaluation/
COPY --from=client /ui/dist dist
USER truthsync
EXPOSE 8000
HEALTHCHECK --interval=30s --timeout=8s --start-period=60s CMD python -c "import os,urllib.request; urllib.request.urlopen('http://127.0.0.1:'+os.environ['PORT']+'/api/health',timeout=5)"
CMD ["sh","-c","exec python -m uvicorn server.app:app --host 0.0.0.0 --port $PORT --no-access-log"]
