const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const Payment = sequelize.define(
  'Payment',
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
    method: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isIn: [['PAYPAL_SANDBOX', 'SINPE']] },
    },
    external_ref: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    amount_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      validate: { min: 0 },
    },
    amount_usd: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      validate: { min: 0 },
    },
    proof_url: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    status: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'PENDIENTE',
      validate: { isIn: [['PENDIENTE', 'VERIFICADO', 'CAPTURADO', 'RECHAZADO', 'REEMBOLSADO']] },
    },
    rejection_reason: {
      type: DataTypes.TEXT,
      allowNull: true,
      validate: {
        isIn: [[
          'Comprobante ilegible',
          'Monto no coincide',
          'Comprobante duplicado',
          'No reflejado en SINPE',
          'Cuenta destino incorrecta',
        ]],
      },
    },
    verified_by: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    paid_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'payments',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = Payment;
