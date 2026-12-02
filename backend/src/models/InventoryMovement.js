const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const InventoryMovement = sequelize.define(
  'InventoryMovement',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    supply_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    movement_type: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isIn: [['IN', 'OUT', 'ADJUST']] },
    },
    reason_code: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'PHYSICAL_COUNT',
      validate: {
        isIn: [[
          'SUPPLIER_RESTOCK',
          'PRODUCTION_CONSUMPTION',
          'DAMAGED_SPOILED',
          'CUSTOMER_RETURN',
          'PHYSICAL_COUNT',
          'INTERNAL_CALIBRATION',
          'ORDER_SALE',
          'ORDER_CANCEL_RESTORE',
        ]],
      },
    },
    qty_delta: {
      type: DataTypes.INTEGER,
      allowNull: false,
      validate: { notZero(value) { if (Number(value) === 0) throw new Error('qty_delta no puede ser 0'); } },
    },
    reference_type: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    reference_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    actor_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    notes: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
  },
  {
    tableName: 'inventory_movements',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = InventoryMovement;
