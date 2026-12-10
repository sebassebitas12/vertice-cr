const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const QuoteRequest = sequelize.define(
  'QuoteRequest',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    code: {
      type: DataTypes.TEXT,
      allowNull: false,
      unique: true,
      validate: { len: [1, 24] },
    },
    user_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    submission_key: { type: DataTypes.UUID, allowNull: true },
    base_product_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    description: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    desired_polymer: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    quantity: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
      validate: { min: 1, max: 99 },
    },
    dimensions_cm: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    ai_notes: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    rejection_reason: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    status: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'RECIBIDA',
      validate: { isIn: [['RECIBIDA', 'EN_REVISION', 'COTIZADA', 'APROBADA', 'RECHAZADA', 'CANCELADA']] },
    },
  },
  {
    tableName: 'quote_requests',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  }
);

module.exports = QuoteRequest;
