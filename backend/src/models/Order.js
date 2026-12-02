const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Order = sequelize.define(
  'Order',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    order_code: {
      type: DataTypes.TEXT,
      allowNull: false,
      unique: true,
      validate: { len: [1, 24] },
    },
    user_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    quote_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    campaign_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    delivery_method: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isIn: [['RETIRO_TALLER', 'CORREOS_CR']] },
    },
    shipping_address: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    tracking_code: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    coupon_code: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    subtotal_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    discount_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    tax_iva_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    shipping_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    total_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      validate: { min: 0 },
    },
    total_usd: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      validate: { min: 0 },
    },
    status: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'PENDIENTE_PAGO',
      validate: {
        isIn: [['PENDIENTE_PAGO', 'PAGADO', 'EN_PRODUCCION', 'LISTO', 'ENVIADO', 'ENTREGADO', 'CANCELADO']],
      },
    },
    idempotency_key: {
      type: DataTypes.TEXT,
      allowNull: false,
      unique: true,
    },
  },
  {
    tableName: 'orders',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  }
);

module.exports = Order;
