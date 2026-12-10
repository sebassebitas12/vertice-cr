const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const RequestAttachment = sequelize.define(
  'RequestAttachment',
  {
    id: {
      type: DataTypes.UUID,
      defaultValue: DataTypes.UUIDV4,
      primaryKey: true,
    },
    request_id: {
      type: DataTypes.UUID,
      allowNull: false,
    },
    file_kind: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isIn: [['PHOTO', 'MODEL_3D', 'PREVIEW_3D']] },
    },
    mime_type: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    size_bytes: {
      type: DataTypes.INTEGER,
      allowNull: false,
      validate: { min: 1 },
    },
    storage_path: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    original_filename: {
      type: DataTypes.TEXT,
      allowNull: true,
    },
    parsed_meta: {
      type: DataTypes.JSONB,
      allowNull: false,
      defaultValue: {},
    },
  },
  {
    tableName: 'request_attachments',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = RequestAttachment;
