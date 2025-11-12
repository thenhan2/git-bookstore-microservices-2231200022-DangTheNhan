import express from 'express';
import axios from 'axios';
import db from './db.js';
import { connectToBroker, publishMessage } from './broker.js';

const app = express();
app.use(express.json());

// RabbitMQ
connectToBroker().catch(err => console.error('Broker init error', err));

// Create order
app.post('/', async (req, res) => {
  // TODO: Implement order creation with the following steps:
  // 1. Validate request body:
  //    - Check productId exists
  //    - Check quantity is positive
  // 2. Call product service to verify product exists:
  //    - Use axios to GET product details
  //    - Handle timeouts and errors
  // 3. Insert order into database:
  //    - Add to orders table with PENDING status
  // 4. Publish order.created event to message broker:
  //    - Include order id, product details, quantity
  // 5. Return success response with order details
  try {
    // 1. Validate request body:
    const { productId, quantity } = req.body;
    if (!productId) {
      return res.status(400).json({ error: 'productId is required' });
    }
    if (!quantity || Number(quantity) <= 0) {
      return res.status(400).json({ error: 'quantity must be a positive number' });
    }

    let product;

    try {
      // 2. Call product service to verify product exists:
      const productResponse = await axios.get(`${process.env.PRODUCT_SERVICE_URL}/${productId}`, {
        timeout: 5000 // 5 giây
      });
      product = productResponse.data;

      if (!product) {
        return res.status(404).json({ error: 'Product not found' });
      }
    } catch (err) {
      console.error('Error calling product service:', err.message);
      if (err.response && err.response.status === 404) {
        return res.status(404).json({ error: 'Product not found' });
      }
      // 503 Service Unavailable
      return res.status(503).json({ error: 'Product service is unavailable' });
    }
    // 3. Insert order into database:
    const status = 'PENDING';
    const totalPrice = product.price * quantity;
    const r = await db.query(
      'INSERT INTO orders (product_id, quantity, status) VALUES ($1, $2, $3) RETURNING *',
      [productId, quantity, status]
    );
    const newOrder = r.rows[0];

    // 4. Publish order.created event to message broker:
    const message = {
      orderId: newOrder.id,
      product: product,
      quantity: newOrder.quantity,
      totalPrice: newOrder.total_price
    };
    publishMessage('order.created', JSON.stringify(message));

    // 5. Return success response with order details
    res.status(201).json(newOrder);

  } catch (err) {
    console.error('Create order error:', err);
    res.status(500).json({ error: 'Internal server error' });
  }

});

// List orders
app.get('/', async (_req, res) => {
  const r = await db.query('SELECT * FROM orders ORDER BY id DESC');
  res.json(r.rows);
});

// Get order by id
app.get('/:id', async (req, res) => {
  const id = Number(req.params.id);
  const r = await db.query('SELECT * FROM orders WHERE id = $1', [id]);
  if (r.rows.length === 0) return res.status(404).json({ error: 'Order not found' });
  res.json(r.rows[0]);
});

const PORT = 8003;
app.listen(PORT, () => console.log(`Order Service running on ${PORT}`));
