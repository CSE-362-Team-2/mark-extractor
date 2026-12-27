FROM python:3.12-slim AS base
WORKDIR /app
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1

# Installed before the code is copied, so code changes don't download it again.
COPY pyproject.toml ./
RUN --mount=type=cache,target=/root/.cache/pip \
    python -c "import tomllib; print('\n'.join(tomllib.load(open('pyproject.toml', 'rb'))['project']['dependencies']))" > requirements.txt \
    && pip install --root-user-action=ignore --retries 10 -r requirements.txt

COPY app ./app

FROM base AS test
RUN --mount=type=cache,target=/root/.cache/pip \
    pip install --root-user-action=ignore --retries 10 "pytest>=8,<10" "httpx>=0.27,<1" "reportlab>=4,<5"
COPY tests ./tests
CMD ["python", "-m", "pytest", "-q", "-p", "no:cacheprovider"]

FROM base AS runner
COPY THIRD_PARTY_NOTICES.md ./
USER nobody
EXPOSE 8001

# One worker process: the models are loaded once and jobs run one at a time.
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8001", "--no-access-log", "--timeout-graceful-shutdown", "5"]
