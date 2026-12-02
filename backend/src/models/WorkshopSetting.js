const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const WorkshopSetting = sequelize.define(
  'WorkshopSetting',
  {
    id: {
      type: DataTypes.SMALLINT,
      primaryKey: true,
      defaultValue: 1,
      validate: { max: 1, min: 1 },
    },
    machine_rate_crc_hour: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 1800.0,
      validate: { min: 0 },
    },
    default_margin_pct: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 35.0,
      validate: { min: 0 },
    },
    default_waste_pct: {
      type: DataTypes.DECIMAL(5, 2),
      allowNull: false,
      defaultValue: 10.0,
      validate: { min: 0 },
    },
    quote_validity_days: {
      type: DataTypes.SMALLINT,
      allowNull: false,
      defaultValue: 7,
      validate: { min: 1, max: 30 },
    },
    min_order_crc: {
      type: DataTypes.DECIMAL(12, 2),
      allowNull: false,
      defaultValue: 3500.0,
      validate: { min: 0 },
    },
    polymer_rates_crc: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {
        PLA: 18,
        'PLA+': 20,
        PETG: 22,
        ABS: 23,
        ASA: 26,
        TPU: 30,
        RESINA: 42,
      },
    },
    sinpe_phone: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: '88452190',
    },
    sinpe_holder: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'Vértice CR Taller 3D',
    },
    workshop_hours: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'Lunes a viernes 8:00 a. m. – 5:30 p. m. · Sábados 9:00 a. m. – 1:00 p. m.',
    },
    shipping_gam_crc: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 2500.0,
      validate: { min: 0 },
    },
    shipping_outside_gam_crc: {
      type: DataTypes.DECIMAL(10, 2),
      allowNull: false,
      defaultValue: 3800.0,
      validate: { min: 0 },
    },
    ai_monthly_budget_usd: {
      type: DataTypes.DECIMAL(8, 2),
      allowNull: false,
      defaultValue: 15.0,
      validate: { min: 0 },
    },
    ai_commercial_paused: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
    notify_weekly_report: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    notify_security_alerts: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    notify_low_stock: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: true,
    },
    updated_by: {
      type: DataTypes.UUID,
      allowNull: true,
    },
  },
  {
    tableName: 'workshop_settings',
    timestamps: true,
    createdAt: false,
    updatedAt: 'updated_at',
  }
);

module.exports = WorkshopSetting;
