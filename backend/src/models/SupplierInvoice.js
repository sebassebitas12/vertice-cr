const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const SupplierInvoice = sequelize.define(
  'SupplierInvoice',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    supplier_name: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    supplier_tax_id: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    hacienda_verified: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    invoice_number: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    invoice_date: {
      type: DataTypes.DATEONLY,
      allowNull: false,
    },
    currency: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'CRC',
      validate: { isIn: [['CRC', 'USD']] },
    },
    exchange_rate_used: {
      type: DataTypes.DECIMAL(10, 4),
      allowNull: true,
    },
    subtotal_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      validate: { min: 0 },
    },
    discount_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    tax_crc: {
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
    extracted_items: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    status: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'BORRADOR',
      validate: { isIn: [['BORRADOR', 'VALIDADA', 'CONTABILIZADA', 'RECHAZADA']] },
    },
    file_url: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    created_by: {
      type: DataTypes.UUID,
      allowNull: true,
    },
  },
  {
    tableName: 'supplier_invoices',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = SupplierInvoice;
