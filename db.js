const mysql = require('mysql2/promise');
require('dotenv').config();

const pool = mysql.createPool({
  host: process.env.DB_HOST || 'f42oxy.h.filess.io',
  port: Number(process.env.DB_PORT || 61032),
  user: process.env.DB_USER || 'sietevidas_droveyouam',
  password: process.env.DB_PASSWORD || 'e66c09558a547a90c13469dc9c888cadcb17fdc9',
  database: process.env.DB_NAME || 'sietevidas_droveyouam',
  waitForConnections: true,
  connectionLimit: 10,
  queueLimit: 0
});

module.exports = pool;