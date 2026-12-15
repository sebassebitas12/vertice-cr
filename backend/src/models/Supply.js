const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Supply = sequelize.define(
  'Supply',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    sku: {
      type: DataTypes.TEXT,
      allowNull: false,
      unique: true,
      validate: { len: [1, 40] },
    },
    name: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { len: [1, 140] },
    },
    supply_type: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isIn: [['FILAMENTO', 'BOQUILLA', 'CAMA_PEI', 'ADHESIVO', 'REPUESTO']] },
    },
    polymer: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    color_name: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    diameter_mm: {
      type: DataTypes.DECIMAL(4, 2),
      allowNull: true,
    },
    cost_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    price_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      validate: { min: 0 },
    },
    stock_qty: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    min_stock: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 3,
      validate: { min: 0 },
    },
    supplier_sku_aliases: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    image_url: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    gallery_urls: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    is_active: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    usage_scope: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'VENTA_Y_TALLER',
      validate: { isIn: [['VENTA_Y_TALLER', 'SOLO_TALLER']] },
    },
  },
  {
    tableName: 'supplies',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  }
);

module.exports = Supply;
