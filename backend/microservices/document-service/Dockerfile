FROM python:3.13-slim
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1
WORKDIR /app
RUN useradd --create-home app
COPY requirements.txt .
RUN pip install --no-cache-dir -r requirements.txt
COPY . .
USER app
EXPOSE 8083
CMD ["sh", "-c", "python manage.py migrate --noinput && gunicorn documentsvc.wsgi:application --bind 0.0.0.0:8083 --workers 2"]
