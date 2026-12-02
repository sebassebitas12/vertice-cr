const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const KnowledgeChunk = sequelize.define(
  'KnowledgeChunk',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    source_type: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isIn: [['PRODUCT_3D', 'SUPPLY', 'POLICY', 'FAQ']] },
    },
    source_id: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    title: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    content: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    metadata: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
    embedding: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
  },
  {
    tableName: 'knowledge_chunks',
    timestamps: true,
    createdAt: false,
    updatedAt: 'updated_at',
  }
);

module.exports = KnowledgeChunk;
