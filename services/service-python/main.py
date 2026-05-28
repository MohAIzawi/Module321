import json
import os
import threading
import time

import pika
import psycopg2
import requests
from fastapi import FastAPI
from pydantic import BaseModel

app = FastAPI(
    title="Processing Service",
    version="1.0.0",
    docs_url="/python/docs",
    openapi_url="/python/openapi.json",
)

DATABASE_URL = os.getenv("DATABASE_URL", "postgres://module321:module321@postgres:5432/module321")
RABBITMQ_HOST = os.getenv("RABBITMQ_HOST", "rabbitmq")
QUEUE_NAME = os.getenv("QUEUE_NAME", "task.created")
TASK_SERVICE_URL = os.getenv("TASK_SERVICE_URL", "http://service-node:3000")


class ProcessedTask(BaseModel):
    id: int
    description: str
    status: str


def init_db():
    while True:
        try:
            conn = psycopg2.connect(DATABASE_URL)
            cursor = conn.cursor()
            cursor.execute(
                "CREATE TABLE IF NOT EXISTS processed_tasks "
                "(id INTEGER PRIMARY KEY, description TEXT NOT NULL, status TEXT NOT NULL)"
            )
            conn.commit()
            conn.close()
            print("PostgreSQL table processed_tasks ready")
            return
        except Exception as error:
            print(f"PostgreSQL unavailable, retrying in 5s: {error}")
            time.sleep(5)


def save_processed_task(task):
    conn = psycopg2.connect(DATABASE_URL)
    cursor = conn.cursor()
    cursor.execute(
        """
        INSERT INTO processed_tasks (id, description, status)
        VALUES (%s, %s, %s)
        ON CONFLICT (id) DO UPDATE SET description = EXCLUDED.description, status = EXCLUDED.status
        """,
        (task["id"], task["description"], "done"),
    )
    conn.commit()
    conn.close()


def notify_task_service(task_id):
    response = requests.patch(
        f"{TASK_SERVICE_URL}/node/tasks/{task_id}/status",
        json={"status": "done"},
        timeout=5,
    )
    response.raise_for_status()


def process_task(channel, method, properties, body):
    task = json.loads(body)
    print(f"Processing task {task['id']}")
    time.sleep(1)
    save_processed_task(task)
    notify_task_service(task["id"])
    channel.basic_ack(delivery_tag=method.delivery_tag)
    print(f"Processed task {task['id']}")


def start_consumer():
    while True:
        try:
            connection = pika.BlockingConnection(pika.ConnectionParameters(host=RABBITMQ_HOST))
            channel = connection.channel()
            channel.queue_declare(queue=QUEUE_NAME, durable=True)
            channel.basic_qos(prefetch_count=1)
            channel.basic_consume(queue=QUEUE_NAME, on_message_callback=process_task)
            print(f"Consuming RabbitMQ queue {QUEUE_NAME}")
            channel.start_consuming()
        except Exception as error:
            print(f"RabbitMQ consumer stopped, retrying in 5s: {error}")
            time.sleep(5)


@app.on_event("startup")
def startup_event():
    init_db()
    thread = threading.Thread(target=start_consumer, daemon=True)
    thread.start()


@app.get("/python/processed-tasks", response_model=list[ProcessedTask])
def get_processed_tasks():
    conn = psycopg2.connect(DATABASE_URL)
    cursor = conn.cursor()
    cursor.execute("SELECT id, description, status FROM processed_tasks ORDER BY id DESC")
    rows = cursor.fetchall()
    conn.close()
    return [ProcessedTask(id=row[0], description=row[1], status=row[2]) for row in rows]


@app.get("/python/health")
def health():
    return {"status": "ok", "service": "service-python"}
