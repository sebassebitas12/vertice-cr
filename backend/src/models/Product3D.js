const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');
const { ALL_ALLOWED_POLYMERS } = require('../constants/polymers');

const Product3D = sequelize.define(
  'Product3D',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    slug: {
      type: DataTypes.TEXT,
      allowNull: false,
      unique: true,
      validate: { len: [1, 120] },
    },
    sku: {
      type: DataTypes.TEXT,
      allowNull: true,
      unique: true,
    },
    name: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { len: [1, 140] },
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '',
    },
    category: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { len: [1, 60] },
    },
    default_polymer: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isIn: [ALL_ALLOWED_POLYMERS] },
    },
    base_price_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      validate: { min: 0 },
    },
    unit_cost_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    est_hours: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      validate: { min: 0.01 },
    },
    stock_mode: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'ON_DEMAND',
      validate: { isIn: [['ON_DEMAND', 'STOCK']] },
    },
    stock_qty: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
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
    variants: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    is_featured: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    is_published: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
  },
  {
    tableName: 'products_3d',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  }
);

module.exports = Product3D;
