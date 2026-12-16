const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const AccountDeletionRequest = sequelize.define(
  'AccountDeletionRequest',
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
    status: {
      type: DataTypes.TEXT,
      allowNull: false,
      defaultValue: 'REQUESTED',
      validate: { isIn: [['REQUESTED', 'COMPLETED', 'CANCELLED']] },
    },
    confirmed_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    completed_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
    cleanup_requested: { type: DataTypes.BOOLEAN, allowNull: false, defaultValue: false },
    legal_note: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
  },
  {
    tableName: 'account_deletion_requests',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = AccountDeletionRequest;
