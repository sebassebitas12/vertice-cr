const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const ExchangeRate = sequelize.define(
  'ExchangeRate',
  {
    id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      primaryKey: true,
    },
    source: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'HACIENDA_CR',
    },
    buy_rate: {
      type: DataTypes.DECIMAL(10, 4),
      allowNull: false,
      validate: { min: 0.0001 },
    },
    sell_rate: {
      type: DataTypes.DECIMAL(10, 4),
      allowNull: false,
      validate: { min: 0.0001 },
    },
    fetched_at: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
    is_fallback: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
  },
  {
    tableName: 'exchange_rates',
    timestamps: false,
  }
);

module.exports = ExchangeRate;
