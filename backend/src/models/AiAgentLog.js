const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const AiAgentLog = sequelize.define(
  'AiAgentLog',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    agent_code: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    provider_model: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    user_id: {
      type: DataTypes.UUID,
      allowNull: true,
    },
    user_role: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    session_id: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    input_summary: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    output_summary: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    tokens_in: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    tokens_out: {
      type: DataTypes.INTEGER,
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    cost_usd: {
      type: DataTypes.DECIMAL(10, 6),
      allowNull: false,
      defaultValue: 0,
      validate: { min: 0 },
    },
    steps_count: {
      type: DataTypes.SMALLINT,
      allowNull: false,
      defaultValue: 1,
      validate: { min: 0 },
    },
    latency_ms: {
      type: DataTypes.INTEGER,
      allowNull: true,
      validate: { min: 0 },
    },
    status: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isIn: [['OK', 'BLOCKED', 'ERROR']] },
    },
    metadata: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
  },
  {
    tableName: 'ai_agent_logs',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = AiAgentLog;
