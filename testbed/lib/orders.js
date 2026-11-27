const fs = require('fs');
const path = require('path');

const FILE = path.join(__dirname, '..', 'data', 'orders.json');

function readOrders() {
  try {
    return JSON.parse(fs.readFileSync(FILE, 'utf8'));
  } catch {
    return [];
  }
}

function writeOrders(orders) {
  fs.mkdirSync(path.dirname(FILE), { recursive: true });
  fs.writeFileSync(FILE, JSON.stringify(orders, null, 2));
}

function addOrder(order) {
  const orders = readOrders();
  const full = { orderId: orders.length + 1, time: new Date().toISOString(), ...order };
  orders.push(full);
  writeOrders(orders);
  return full;
}

function resetOrders() {
  writeOrders([]);
}

module.exports = { readOrders, addOrder, resetOrders };
