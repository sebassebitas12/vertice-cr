const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Quote = sequelize.define(
  'Quote',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    request_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    supply_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    version_num: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
      validate: { min: 1 },
    },
    quantity: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 1,
      validate: { min: 1, max: 99 },
    },
    material_cost_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      validate: { min: 0 },
    },
    labor_cost_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      validate: { min: 0 },
    },
    tax_iva_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    net_profit_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0,
    },
    total_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      validate: { min: 0 },
    },
    rate_used: {
      type: DataTypes.DECIMAL(10, 4),
      allowNull: false,
      validate: { min: 0.0001 },
    },
    calc_params: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    client_note: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '',
    },
    status: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'BORRADOR',
      validate: { isIn: [['BORRADOR', 'ENVIADA', 'ACEPTADA', 'VENCIDA', 'RECHAZADA']] },
    },
    approved_by: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    valid_until: {
      type: DataTypes.DATEONLY,
      allowNull: false,
    },
  },
  {
    tableName: 'quotes',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = Quote;
