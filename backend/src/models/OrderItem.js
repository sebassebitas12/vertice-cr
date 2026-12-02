const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const OrderItem = sequelize.define(
  'OrderItem',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    order_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    item_kind: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isIn: [['SUPPLY', 'PRODUCT_3D', 'CUSTOM']] },
    },
    supply_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    product_3d_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    item_label: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    qty: {
      type: DataTypes.INTEGER,
      allowNull: false,
      validate: { min: 1 },
    },
    unit_price_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      validate: { min: 0 },
    },
  },
  {
    tableName: 'order_items',
    timestamps: false,
  }
);

module.exports = OrderItem;
