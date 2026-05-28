const express = require('express');
const amqp = require('amqplib');
const { Pool } = require('pg');
const swaggerJsdoc = require('swagger-jsdoc');
const swaggerUi = require('swagger-ui-express');

const app = express();
app.use(express.json());

const PORT = process.env.PORT || 3000;
const DATABASE_URL = process.env.DATABASE_URL || 'postgres://module321:module321@postgres:5432/module321';
const RABBITMQ_URL = process.env.RABBITMQ_URL || 'amqp://rabbitmq';
const QUEUE_NAME = process.env.QUEUE_NAME || 'task.created';

const pool = new Pool({ connectionString: DATABASE_URL });

async function initDb() {
  while (true) {
    try {
      await pool.query(
        'CREATE TABLE IF NOT EXISTS tasks (id SERIAL PRIMARY KEY, description TEXT NOT NULL, status TEXT NOT NULL)'
      );
      console.log('PostgreSQL table tasks ready');
      return;
    } catch (error) {
      console.error('PostgreSQL unavailable, retrying in 5s:', error.message);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}
initDb();

const swaggerSpec = swaggerJsdoc({
  definition: {
    openapi: '3.0.0',
    info: { title: 'Task Service', version: '1.0.0' },
  },
  apis: ['./index.js'],
});

app.use('/node/api-docs', swaggerUi.serve, swaggerUi.setup(swaggerSpec));

let channel;
async function connectRabbit() {
  while (!channel) {
    try {
      const conn = await amqp.connect(RABBITMQ_URL);
      channel = await conn.createChannel();
      await channel.assertQueue(QUEUE_NAME, { durable: true });
      console.log(`Connected to RabbitMQ queue ${QUEUE_NAME}`);
    } catch (error) {
      console.error('RabbitMQ unavailable, retrying in 5s:', error.message);
      await new Promise((resolve) => setTimeout(resolve, 5000));
    }
  }
}
connectRabbit();

/**
 * @swagger
 * /node/tasks:
 *   get:
 *     summary: Liste toutes les taches
 *     responses:
 *       200:
 *         description: Liste des taches
 */
app.get('/node/tasks', async (req, res) => {
  try {
    const result = await pool.query('SELECT id, description, status FROM tasks ORDER BY id DESC');
    res.json(result.rows);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @swagger
 * /node/tasks:
 *   post:
 *     summary: Cree une tache et publie un message RabbitMQ
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - description
 *             properties:
 *               description:
 *                 type: string
 *     responses:
 *       201:
 *         description: Tache creee
 */
app.post('/node/tasks', async (req, res) => {
  const { description } = req.body;
  if (!description) return res.status(400).json({ error: 'description is required' });
  if (!channel) return res.status(503).json({ error: 'RabbitMQ channel is not ready' });

  try {
    const result = await pool.query(
      'INSERT INTO tasks (description, status) VALUES ($1, $2) RETURNING id, description, status',
      [description, 'pending']
    );
    const task = result.rows[0];
    channel.sendToQueue(QUEUE_NAME, Buffer.from(JSON.stringify(task)), { persistent: true });
    res.status(201).json(task);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

/**
 * @swagger
 * /node/tasks/{taskId}/status:
 *   patch:
 *     summary: Met a jour le statut d'une tache
 *     parameters:
 *       - in: path
 *         name: taskId
 *         required: true
 *         schema:
 *           type: integer
 *     requestBody:
 *       required: true
 *       content:
 *         application/json:
 *           schema:
 *             type: object
 *             required:
 *               - status
 *             properties:
 *               status:
 *                 type: string
 *     responses:
 *       200:
 *         description: Statut mis a jour
 */
app.patch('/node/tasks/:taskId/status', async (req, res) => {
  const { taskId } = req.params;
  const { status } = req.body;
  if (!status) return res.status(400).json({ error: 'status is required' });

  try {
    const result = await pool.query(
      'UPDATE tasks SET status = $1 WHERE id = $2 RETURNING id, description, status',
      [status, taskId]
    );
    if (result.rowCount === 0) return res.status(404).json({ error: 'task not found' });
    res.json(result.rows[0]);
  } catch (error) {
    res.status(500).json({ error: error.message });
  }
});

app.get('/node/health', (req, res) => {
  res.json({ status: 'ok', service: 'service-node' });
});

app.listen(PORT, () => console.log(`Task service on ${PORT}`));
