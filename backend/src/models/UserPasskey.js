const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const UserPasskey = sequelize.define(
  'UserPasskey',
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
    credential_id: {
      type: DataTypes.TEXT,
      allowNull: false,
      unique: true,
    },
    public_key: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    counter: {
      type: DataTypes.BIGINT,
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    device_name: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'Dispositivo',
    },
    transports: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: [],
    },
    last_used_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'user_passkeys',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = UserPasskey;
