FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
RUN useradd --create-home app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY app app
# Local-disk storage (OBJECT_STORAGE_PROVIDER=local); mount a volume here so files survive restarts.
RUN mkdir -p /data/objects && chown app /data/objects
USER app
EXPOSE 8084
CMD ["uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8084"]
