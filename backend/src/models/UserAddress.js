const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const UserAddress = sequelize.define(
  'UserAddress',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    user_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    label: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { len: [1, 50] },
    },
    recipient_name: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { len: [2, 120] },
    },
    phone_cr: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { is: /^[0-9]{8}$/ },
    },
    province: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    canton: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    district: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    address_details: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { len: [10, 1000] },
    },
    postal_code: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    is_default: {
      type: DataTypes.BOOLEAN,
      allowNull: false,
      defaultValue: false,
    },
  },
  {
    tableName: 'user_addresses',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: 'updated_at',
  }
);

module.exports = UserAddress;
