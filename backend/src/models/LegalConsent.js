const { DataTypes } = require('sequelize');
const { sequelize } = require('../config/database');

const LegalConsent = sequelize.define(
  'LegalConsent',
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
    doc_type: {
      type: DataTypes.TEXT,
      allowNull: false,
      validate: { isIn: [['PRIVACY', 'TERMS', 'PURCHASE', 'PHOTO_3D', 'VISION', 'MARKETING']] },
    },
    policy_version: {
      type: DataTypes.TEXT,
      allowNull: false,
    },
    source: { type: DataTypes.TEXT, defaultValue: 'legacy' },
    resource_id: DataTypes.UUID,
    revoked_at: DataTypes.DATE,
    accepted_at: {
      type: DataTypes.DATE,
      allowNull: false,
      defaultValue: DataTypes.NOW,
    },
  },
  {
    tableName: 'legal_consents',
    timestamps: false,
  }
);

module.exports = LegalConsent;
