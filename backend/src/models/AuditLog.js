const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const AuditLog = sequelize.define(
  'AuditLog',
  {
    id: {
      type: DataTypes.BIGINT,
      autoIncrement: true,
      primaryKey: true,
    },
    event_code: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    entity_type: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    entity_id: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    actor_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    actor_role: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    ip_masked: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    before_data: {
      type: DataTypes.JSONB,
      allowNull: true,
    },
    after_data: {
      type: DataTypes.JSONB,
      allowNull: true,
    },
    metadata: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
  },
  {
    tableName: 'audit_logs',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = AuditLog;
