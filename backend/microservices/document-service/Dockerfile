FROM python:3.12-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
RUN useradd --create-home app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
# Local-disk storage, shared with evidence-service.
RUN mkdir -p /data/objects && chown app /data/objects
USER app
EXPOSE 8083
CMD ["sh", "-c", "python manage.py migrate --noinput && python manage.py migrate --noinput --database partners && gunicorn documentsvc.wsgi:application --bind 0.0.0.0:8083 --workers ${WEB_WORKERS:-2} --worker-class gthread --threads ${WEB_THREADS:-8} --keep-alive 65"]
