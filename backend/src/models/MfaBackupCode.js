const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const MfaBackupCode = sequelize.define(
  'MfaBackupCode',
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
    code_hash: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    used_at: {
      type: DataTypes.DATE,
      allowNull: true,
    },
  },
  {
    tableName: 'mfa_backup_codes',
    timestamps: true,
    createdAt: 'created_at',
    updatedAt: false,
  }
);

module.exports = MfaBackupCode;
