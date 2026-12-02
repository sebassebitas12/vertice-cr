const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const N8nWebhookLog = sequelize.define(
  'N8nWebhookLog',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    event_id: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    workflow_code: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isIn: [['WF-01', 'WF-02', 'WF-03']] },
    },
    event_name: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    http_status: {
      type: DataTypes.SMALLINT,
      allowNull: true,
    },
    retry_count: {
      type: DataTypes.SMALLINT,
      allowNull: false,
      defaultValue: 0,
    },
    payload_meta: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
  },
  {
    tableName: 'n8n_webhook_logs',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = N8nWebhookLog;
