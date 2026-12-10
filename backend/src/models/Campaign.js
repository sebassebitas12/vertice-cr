const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Campaign = sequelize.define(
  'Campaign',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    name: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'Campaña web',
    },
    slug: {
      type: DataTypes.TEXT,
      allowNull: true,
      unique: true,
    },
    target_type: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isIn: [['PRODUCT_3D', 'SUPPLY', 'GENERAL']] },
    },
    target_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    destination_path: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '/',
    },
    objective: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    budget_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    coupon_code: {
      type: DataTypes.TEXT,
      allowNull: true,
      unique: true,
    },
    discount_pct: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0, max: 100 },
    },
    max_uses: {
      type: DataTypes.INTEGER,
      allowNull: true,
      validate: { min: 1 },
    },
    uses_count: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    clicks_count: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    post_copy: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '',
    },
    ad_copy: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '',
    },
    story_copy: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '',
    },
    creative_assets: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: { images: [], selectedId: null },
    },
    tokens_used: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    cost_usd: {
      type: DataTypes.DECIMAL(10, 6),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    status: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'DRAFT',
      validate: { isIn: [['DRAFT', 'APPROVED', 'ARCHIVED']] },
    },
    approved_by: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    created_by: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    starts_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    ends_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'campaigns',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  }
);

module.exports = Campaign;
